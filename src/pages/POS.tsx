import { useMemo, useState, useEffect } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { motion, AnimatePresence } from "framer-motion";
import {
  ShoppingCart, Search, Plus, Minus, Trash2, Package, User, X,
  Banknote, Smartphone, CreditCard as CardIcon, Clock, Printer, Check, UserPlus, ChevronDown,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { money, qty } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { useOpenShift } from "@/hooks/useOpenShift";
import { Link } from "react-router-dom";
import { ReceiptPrint, type PrintableSale } from "@/components/ReceiptPrint";
import { initiateMpesaStk } from "@/lib/mpesa.functions";
import {
  cacheGet,
  cacheSet,
  enqueuePendingSale,
  enqueuePendingCustomer,
  appendCachedCustomer,
} from "@/lib/offline-db";

interface ProductLite {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  selling_price: number;
  cost_price: number;
  product_categories: { name: string } | null;
  product_stock: { quantity: number; branch_id: string }[];
}

interface CartLine {
  product_id: string;
  name: string;
  unit: string;
  unit_price: number;
  cost_price: number;
  quantity: number;
}

type PayMethod = "cash" | "mpesa" | "card";

interface PayLine {
  method: PayMethod;
  amount: string;
  reference: string;
}

export default function POS() {
  const { user, profile } = useAuth();
  const shift = useOpenShift();
  const qc = useQueryClient();

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState<string>("");
  const [discount, setDiscount] = useState("0");
  const [saleType, setSaleType] = useState<"cash" | "credit">("cash");
  const [payments, setPayments] = useState<PayLine[]>([{ method: "cash", amount: "", reference: "" }]);
  const [showCheckout, setShowCheckout] = useState(false);
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [receipt, setReceipt] = useState<PrintableSale | null>(null);
  const stkPush = useServerFn(initiateMpesaStk);

  const branchId = shift.data?.branch_id ?? null;

  const { data: products = [] } = useQuery<ProductLite[]>({
    queryKey: ["pos_products", branchId],
    enabled: !!branchId,
    queryFn: async () => {
      try {
        const { data, error } = await supabase
          .from("products")
          .select("id,name,sku,unit,selling_price,cost_price,product_categories(name),product_stock(quantity,branch_id)")
          .eq("is_active", true)
          .order("name");
        if (error) throw error;
        const rows = (data as unknown as ProductLite[]) ?? [];
        void cacheSet(`pos_products:${branchId}`, rows);
        return rows;
      } catch (e) {
        const cached = await cacheGet<ProductLite[]>(`pos_products:${branchId}`);
        if (cached) return cached;
        throw e;
      }
    },
  });

  const { data: cats = [] } = useQuery({
    queryKey: ["categories_min"],
    queryFn: async () => {
      try {
        const { data, error } = await supabase.from("product_categories").select("id,name").order("name");
        if (error) throw error;
        const rows = data ?? [];
        void cacheSet("categories_min", rows);
        return rows;
      } catch (e) {
        const cached = await cacheGet<{ id: string; name: string }[]>("categories_min");
        if (cached) return cached;
        throw e;
      }
    },
  });

  const { data: customers = [] } = useQuery({
    queryKey: ["customers_min"],
    queryFn: async () => {
      try {
        const { data, error } = await supabase.from("customers").select("id,name,current_balance,credit_limit").order("name");
        if (error) throw error;
        const rows = data ?? [];
        void cacheSet("customers_min", rows);
        return rows;
      } catch (e) {
        const cached = await cacheGet<{ id: string; name: string; current_balance: number; credit_limit: number }[]>("customers_min");
        if (cached) return cached;
        throw e;
      }
    },
  });

  const filteredProducts = useMemo(() => {
    const s = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category && p.product_categories?.name !== category) return false;
      if (!s) return true;
      return p.name.toLowerCase().includes(s) || (p.sku ?? "").toLowerCase().includes(s);
    });
  }, [products, search, category]);

  const stockOf = (p: ProductLite) =>
    (p.product_stock ?? []).filter((r) => r.branch_id === branchId).reduce((s, r) => s + Number(r.quantity), 0);

  const subtotal = useMemo(() => cart.reduce((s, l) => s + l.quantity * l.unit_price, 0), [cart]);
  const total = Math.max(0, subtotal - (Number(discount) || 0));
  const paid = useMemo(() => payments.reduce((s, p) => s + (Number(p.amount) || 0), 0), [payments]);
  const balance = Math.max(0, total - paid);

  useEffect(() => {
    // Auto-fill first payment amount to total on open
    if (showCheckout && payments.length === 1 && !payments[0].amount) {
      setPayments([{ ...payments[0], amount: String(total) }]);
    }
  }, [showCheckout]); // eslint-disable-line

  const addToCart = (p: ProductLite) => {
    const stock = stockOf(p);
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.product_id === p.id);
      if (idx >= 0) {
        const next = [...prev];
        const newQty = next[idx].quantity + 1;
        if (newQty > stock) { toast.error("Insufficient stock"); return prev; }
        next[idx] = { ...next[idx], quantity: newQty };
        return next;
      }
      if (stock < 1) { toast.error("Out of stock"); return prev; }
      return [
        ...prev,
        {
          product_id: p.id, name: p.name, unit: p.unit,
          unit_price: Number(p.selling_price), cost_price: Number(p.cost_price), quantity: 1,
        },
      ];
    });
  };

  const setLineQty = (id: string, q: number) => {
    const p = products.find((x) => x.id === id);
    const stock = p ? stockOf(p) : 0;
    if (q < 1) return setCart((prev) => prev.filter((l) => l.product_id !== id));
    if (q > stock) { toast.error("Insufficient stock"); return; }
    setCart((prev) => prev.map((l) => (l.product_id === id ? { ...l, quantity: q } : l)));
  };

  const setLinePrice = (id: string, price: number) => {
    setCart((prev) => prev.map((l) => (l.product_id === id ? { ...l, unit_price: price } : l)));
  };

  const clearCart = () => {
    setCart([]); setDiscount("0"); setCustomerId(""); setSaleType("cash");
    setPayments([{ method: "cash", amount: "", reference: "" }]);
  };

  const process = useMutation({
    mutationFn: async () => {
      if (!branchId || !shift.data) throw new Error("Open a shift first");
      if (!cart.length) throw new Error("Cart is empty");
      if (saleType === "credit" && !customerId) throw new Error("Choose a customer for credit sales");
      if (saleType === "cash" && paid < total) throw new Error("Cash sale not fully paid");

      const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
      const mpesaResults: { reference: string | null; checkoutId?: string }[] = [];
      const withTimeout = <T,>(p: Promise<T>, ms: number) =>
        Promise.race([
          p,
          new Promise<T>((_, rej) => setTimeout(() => rej(new Error("Request timeout")), ms)),
        ]);

      const payload = {
        _branch_id: branchId,
        _shift_id: shift.data.id,
        _customer_id: customerId || null,
        _sale_type: saleType,
        _discount: Number(discount) || 0,
        _tax: 0,
        _notes: null,
        _items: cart.map((l) => ({
          product_id: l.product_id,
          product_name: l.name,
          quantity: l.quantity,
          unit_price: l.unit_price,
          cost_price: l.cost_price,
        })),
        _payments: payments
          .filter((p) => Number(p.amount) > 0)
          .map((p) => ({
            method: p.method,
            amount: Number(p.amount),
            reference: null,
            mpesa_status: p.method === "mpesa" ? "stubbed" : null,
          })),
      };

      if (isOffline) {
        const tempId = await enqueuePendingSale(payload);
        toast.success("Offline — sale queued & will sync when online");
        return buildOfflineReceipt(tempId);
      }

      // Fire STK push for any M-Pesa payment line — best effort, non-blocking.
      // If the STK helper stalls, fails, or isn't configured (e.g. static SPA build),
      // we still complete the sale and print the receipt; the line is marked as `stubbed`
      // so it can be reconciled later.
      const mpesaLines = payments.filter((p) => p.method === "mpesa" && Number(p.amount) > 0);
      for (const line of mpesaLines) {
        if (!line.reference) continue; // no phone → treat as stubbed, don't block
        try {
          const res = await withTimeout(
            stkPush({
              data: {
                phone: line.reference,
                amount: Number(line.amount),
                reference: `SAPIEN-${Date.now().toString().slice(-6)}`,
                description: "Sapien Farmcare Sale",
              },
            }),
            15000,
          );
          toast.success(res.message || "STK push sent — customer confirms on phone");
          mpesaResults.push({ reference: line.reference, checkoutId: res.checkoutRequestId });
        } catch (e) {
          // Non-fatal: warn cashier but proceed with sale so the receipt still prints
          toast.warning(`M-Pesa STK skipped: ${(e as Error).message}`);
        }
      }

      const finalPayload = {
        ...payload,
        _payments: payments
          .filter((p) => Number(p.amount) > 0)
          .map((p) => {
            const match = mpesaResults.find((r) => r.reference === p.reference);
            return {
              method: p.method,
              amount: Number(p.amount),
              reference: match?.checkoutId || p.reference || null,
              mpesa_status: p.method === "mpesa" ? (match ? "initiated" : "stubbed") : null,
            };
          }),
      };

      const buildOfflineReceipt = (tempId: string): PrintableSale => {
        const branchName = "";
        const cust = customers.find((c: { id: string; name: string }) => c.id === customerId) ?? null;
        return {
          receipt_no: tempId,
          created_at: new Date().toISOString(),
          total,
          amount_paid: saleType === "credit" ? paid : total,
          balance_due: saleType === "credit" ? Math.max(0, total - paid) : 0,
          sale_type: saleType,
          payment_status: saleType === "credit" ? (paid <= 0 ? "credit" : paid < total ? "partial" : "paid") : "paid",
          customers: cust ? { name: cust.name, phone: null } : null,
          branches: { name: branchName, phone: null, address: null },
          cashier_name: profile?.full_name ?? user?.email ?? null,
          sale_items: cart.map((l) => ({
            product_name: l.name, quantity: l.quantity, unit_price: l.unit_price,
            subtotal: l.quantity * l.unit_price,
          })),
          payments: payload._payments.map((p) => ({
            method: p.method, amount: p.amount, reference: p.reference,
          })),
        };
      };

      const isNetworkError = (err: unknown) => {
        const msg = (err as { message?: string })?.message ?? "";
        return /fetch|network|failed to fetch|load failed|timeout|networkerror|offline/i.test(msg);
      };

      const buildPartialReceipt = (receiptNo: string): PrintableSale => {
        const branchName = "";
        const cust = customers.find((c: { id: string; name: string }) => c.id === customerId) ?? null;
        return {
          receipt_no: receiptNo,
          created_at: new Date().toISOString(),
          total,
          amount_paid: saleType === "credit" ? paid : total,
          balance_due: saleType === "credit" ? Math.max(0, total - paid) : 0,
          sale_type: saleType,
          payment_status: saleType === "credit" ? (paid <= 0 ? "credit" : paid < total ? "partial" : "paid") : "paid",
          customers: cust ? { name: cust.name, phone: null } : null,
          branches: { name: branchName, phone: null, address: null },
          cashier_name: profile?.full_name ?? user?.email ?? null,
          sale_items: cart.map((l) => ({
            product_name: l.name, quantity: l.quantity, unit_price: l.unit_price,
            subtotal: l.quantity * l.unit_price,
          })),
          payments: payload._payments.map((p) => ({
            method: p.method, amount: p.amount, reference: p.reference,
          })),
        };
      };

      // Offline path — queue and return a local receipt
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const tempId = await enqueuePendingSale(payload);
        toast.success("Offline — sale queued & will sync when online");
        return buildOfflineReceipt(tempId);
      }

      let processedSaleInfo: { sale_id: string; receipt_no: string; total: number; balance_due: number } | null = null;
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await withTimeout(supabase.rpc("process_sale", payload as any), 15000);
        if (error) throw error;
        processedSaleInfo = data as { sale_id: string; receipt_no: string; total: number; balance_due: number };

        // Fetch the full sale for printing
        const { data: full, error: fe } = await withTimeout(
          supabase
            .from("sales")
            .select("receipt_no,created_at,total,amount_paid,balance_due,sale_type,payment_status,customers(name,phone),branches(name,phone,address),sale_items(product_name,quantity,unit_price,subtotal),payments(method,amount,reference)")
            .eq("id", processedSaleInfo.sale_id)
            .single(),
          15000,
        );
        if (fe) throw fe;
        return { ...(full as unknown as PrintableSale), cashier_name: profile?.full_name ?? user?.email ?? null };
      } catch (e) {
        if (processedSaleInfo && isNetworkError(e)) {
          toast.success(`Sale recorded as ${processedSaleInfo.receipt_no} (offline receipt)`);
          return buildPartialReceipt(processedSaleInfo.receipt_no);
        }
        if (isNetworkError(e)) {
          const tempId = await enqueuePendingSale(payload);
          toast.success("Network error — sale queued & will sync when online");
          return buildOfflineReceipt(tempId);
        }
        throw e;
      }
    },
    onSuccess: (full) => {
      toast.success(`Sale ${full.receipt_no} recorded`);
      setReceipt(full);
      setShowCheckout(false);
      clearCart();
      // Auto-print thermal receipt
      setTimeout(() => window.print(), 250);
      qc.invalidateQueries({ queryKey: ["pos_products"] });
      qc.invalidateQueries({ queryKey: ["open_shift"] });
      qc.invalidateQueries({ queryKey: ["sales"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["customers_min"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (shift.isLoading) return <div className="p-8 text-center text-muted-foreground">Loading…</div>;

  if (!shift.data) {
    return (
      <div className="max-w-lg mx-auto neu p-10 text-center">
        <div className="neu-primary w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4">
          <Clock className="h-6 w-6" />
        </div>
        <h2 className="text-xl font-bold mb-2">No open shift</h2>
        <p className="text-sm text-muted-foreground mb-5">You must open a shift before you can ring up sales.</p>
        <Link to="/shifts" className="neu-success px-5 py-2.5 text-sm font-semibold text-white inline-block">
          Go to shifts
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-[1600px] mx-auto grid lg:grid-cols-[1fr_400px] gap-4 h-[calc(100vh-140px)]">
      {/* Product panel */}
      <div className="neu p-4 flex flex-col min-h-0">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <div className="neu-inset-sm flex items-center gap-2 px-3 py-2 flex-1 min-w-[220px]">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products by name or SKU…"
              className="flex-1 bg-transparent outline-none text-sm" autoFocus />
          </div>
          <select className="neu-input max-w-[180px]" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {cats.map((c: { id: string; name: string }) => (
              <option key={c.id} value={c.name}>{c.name}</option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 overflow-y-auto pr-1 -mr-1 flex-1">
          {filteredProducts.map((p) => {
            const stock = stockOf(p);
            const out = stock <= 0;
            return (
              <button
                key={p.id}
                disabled={out}
                onClick={() => addToCart(p)}
                className={`neu-pressable p-3 text-left disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                <div className="neu-inset-sm w-9 h-9 rounded-lg flex items-center justify-center mb-2">
                  <Package className="h-4 w-4 text-primary" />
                </div>
                <div className="text-sm font-semibold line-clamp-2 min-h-[2.5rem]">{p.name}</div>
                <div className="text-[10px] uppercase text-muted-foreground mt-0.5">{p.unit}</div>
                <div className="mt-2 flex items-center justify-between">
                  <span className="font-bold text-primary">{money(p.selling_price)}</span>
                  <span className={`text-[10px] font-semibold ${out ? "text-destructive" : "text-muted-foreground"}`}>
                    {out ? "OUT" : `${qty(stock)} left`}
                  </span>
                </div>
              </button>
            );
          })}
          {filteredProducts.length === 0 && (
            <div className="col-span-full text-center text-muted-foreground py-10 text-sm">No products match.</div>
          )}
        </div>
      </div>

      {/* Cart panel */}
      <div className="neu p-4 flex flex-col min-h-0">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-primary" />
            <h3 className="font-bold">Current sale</h3>
          </div>
          {cart.length > 0 && (
            <button onClick={clearCart} className="text-xs text-destructive neu-pressable px-2 py-1">Clear</button>
          )}
        </div>

        <div className="mb-3">
          <CustomerPicker
            customers={customers as CustomerMin[]}
            value={customerId}
            onChange={setCustomerId}
            onAddNew={() => setShowNewCustomer(true)}
          />
        </div>


        <div className="flex-1 overflow-y-auto -mx-1 px-1 space-y-2">
          {cart.length === 0 && (
            <div className="text-center text-muted-foreground py-10 text-sm">Tap products to add to cart.</div>
          )}
          <AnimatePresence>
            {cart.map((l) => (
              <motion.div
                key={l.product_id}
                initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }}
                className="neu-inset-sm p-3"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{l.name}</div>
                    <div className="text-xs text-muted-foreground">{l.unit}</div>
                  </div>
                  <button className="neu-pressable p-1 text-destructive"
                    onClick={() => setLineQty(l.product_id, 0)}>
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1">
                    <button className="neu-pressable w-7 h-7 flex items-center justify-center"
                      onClick={() => setLineQty(l.product_id, l.quantity - 1)}>
                      <Minus className="h-3 w-3" />
                    </button>
                    <input type="number" step="0.001" value={l.quantity}
                      onChange={(e) => setLineQty(l.product_id, Number(e.target.value))}
                      className="neu-input w-16 text-center py-1 text-sm" />
                    <button className="neu-pressable w-7 h-7 flex items-center justify-center"
                      onClick={() => setLineQty(l.product_id, l.quantity + 1)}>
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                  <span className="text-xs text-muted-foreground">×</span>
                  <input type="number" step="0.01" value={l.unit_price}
                    onChange={(e) => setLinePrice(l.product_id, Number(e.target.value))}
                    className="neu-input w-24 text-right py-1 text-sm" />
                  <div className="ml-auto text-sm font-bold">
                    {money(l.quantity * l.unit_price)}
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        <div className="mt-3 pt-3 border-t border-border/50 space-y-1.5 text-sm">
          <Row label="Subtotal" value={money(subtotal)} />
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Discount</span>
            <input type="number" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)}
              className="neu-input w-24 text-right py-1 text-sm" />
          </div>
          <div className="flex items-center justify-between text-lg pt-2">
            <span className="font-semibold">Total</span>
            <span className="font-bold text-primary">{money(total)}</span>
          </div>
        </div>

        <button
          disabled={cart.length === 0}
          onClick={() => setShowCheckout(true)}
          className="neu-success mt-3 py-3 font-semibold flex items-center justify-center gap-2 text-white disabled:opacity-50"
        >
          <Check className="h-4 w-4" /> Charge {money(total)}
        </button>
      </div>

      {/* Checkout */}
      {showCheckout && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
            className="neu bg-background w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold">Payment</h2>
              <button onClick={() => setShowCheckout(false)} className="neu-pressable p-2"><X className="h-4 w-4" /></button>
            </div>

            <div className="grid grid-cols-2 gap-2 mb-4">
              {(["cash", "credit"] as const).map((t) => {
                const active = saleType === t;
                return (
                  <button
                    key={t}
                    onClick={() => setSaleType(t)}
                    className={`py-2.5 text-sm font-semibold capitalize rounded-xl transition-all ${
                      active
                        ? "neu-success text-white shadow-md"
                        : "neu-pressable text-foreground"
                    }`}
                  >
                    {t === "cash" ? "Immediate" : "On credit"}
                  </button>
                );
              })}
            </div>


            {saleType === "credit" && (
              <div className="neu-inset-sm p-3 mb-4">
                <div className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1">
                  <User className="h-3 w-3" /> Customer for credit sale
                </div>
                <CustomerPicker
                  customers={customers as CustomerMin[]}
                  value={customerId}
                  onChange={setCustomerId}
                  onAddNew={() => setShowNewCustomer(true)}
                />
                {!customerId && (
                  <div className="text-[11px] text-destructive mt-2">Select or add a customer to continue.</div>
                )}
              </div>
            )}


            <div className="space-y-2 mb-4">
              {payments.map((p, i) => (
                <div key={i} className="neu-inset-sm p-3">
                  <div className="flex items-center gap-2 mb-2">
                    <select className="neu-input flex-1 text-sm py-1.5" value={p.method}
                      onChange={(e) => {
                        const c = [...payments]; c[i] = { ...p, method: e.target.value as PayMethod }; setPayments(c);
                      }}>
                      <option value="cash">Cash</option>
                      <option value="mpesa">M-Pesa</option>
                      <option value="card">Card</option>
                    </select>
                    {payments.length > 1 && (
                      <button onClick={() => setPayments(payments.filter((_, x) => x !== i))}
                        className="neu-pressable p-1.5 text-destructive"><X className="h-3 w-3" /></button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" step="0.01" placeholder="Amount" className="neu-input text-sm py-1.5"
                      value={p.amount} onChange={(e) => {
                        const c = [...payments]; c[i] = { ...p, amount: e.target.value }; setPayments(c);
                      }} />
                    <input placeholder={p.method === "mpesa" ? "Customer phone (e.g. 07XX…)" : "Reference"}
                      className="neu-input text-sm py-1.5"
                      value={p.reference} onChange={(e) => {
                        const c = [...payments]; c[i] = { ...p, reference: e.target.value }; setPayments(c);
                      }} />
                  </div>
                  {p.method === "mpesa" && (
                    <div className="mt-2 text-[10px] text-muted-foreground flex items-center gap-1">
                      <Smartphone className="h-3 w-3" /> STK Push will prompt the customer's phone to confirm.
                    </div>
                  )}
                </div>
              ))}
              <button onClick={() => setPayments([...payments, { method: "cash", amount: "", reference: "" }])}
                className="neu-pressable w-full py-2 text-xs flex items-center justify-center gap-1">
                <Plus className="h-3 w-3" /> Split payment
              </button>
            </div>

            <div className="neu-inset-sm p-3 mb-4 space-y-1 text-sm">
              <Row label="Total due" value={money(total)} />
              <Row label="Paid" value={money(paid)} />
              <Row label={saleType === "credit" ? "On credit" : "Change"}
                value={money(saleType === "credit" ? balance : Math.max(0, paid - total))}
                emphasize />
            </div>

            <div className="grid grid-cols-3 gap-2 mb-4 text-xs">
              <QuickPay label="Cash" icon={Banknote} onClick={() => setPayments([{ method: "cash", amount: String(total), reference: "" }])} />
              <QuickPay label="M-Pesa" icon={Smartphone} onClick={() => setPayments([{ method: "mpesa", amount: String(total), reference: "" }])} />
              <QuickPay label="Card" icon={CardIcon} onClick={() => setPayments([{ method: "card", amount: String(total), reference: "" }])} />
            </div>

            <div className="flex justify-end gap-2">
              <button className="neu-pressable px-4 py-2 text-sm" onClick={() => setShowCheckout(false)}>Cancel</button>
              <button
                disabled={process.isPending || (saleType === "cash" && paid < total) || (saleType === "credit" && !customerId)}
                onClick={() => process.mutate()}
                className="neu-success px-4 py-2 text-sm font-semibold flex items-center gap-2 text-white disabled:opacity-50"
              >
                {process.isPending ? "Processing…" : <><Check className="h-4 w-4" /> Complete sale</>}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Receipt */}
      {receipt && (
        <>
          <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 print:hidden">
            <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
              className="neu bg-background w-full max-w-sm p-6 text-center">
              <div className="w-14 h-14 rounded-full bg-[color-mix(in_oklab,var(--success)_20%,transparent)] text-[color:var(--success)] flex items-center justify-center mx-auto mb-3">
                <Check className="h-7 w-7" />
              </div>
              <h2 className="text-xl font-bold">Sale complete</h2>
              <p className="text-sm text-muted-foreground mb-3">Receipt {receipt.receipt_no}</p>
              <div className="text-3xl font-extrabold text-primary mb-1">{money(receipt.total)}</div>
              {receipt.balance_due > 0 && (
                <p className="text-xs text-[color:var(--warning)] mb-3">On credit: {money(receipt.balance_due)}</p>
              )}
              <div className="flex gap-2 mt-4">
                <button className="neu-success flex-1 py-2 text-sm font-semibold text-white flex items-center justify-center gap-1"
                  onClick={() => window.print()}>
                  <Printer className="h-3 w-3" /> Reprint
                </button>
                <button className="neu-pressable flex-1 py-2 text-sm font-semibold"
                  onClick={() => setReceipt(null)}>
                  New sale
                </button>
              </div>
            </motion.div>
          </div>
          <ReceiptPrint sale={receipt} />
        </>
      )}

      {showNewCustomer && (
        <NewCustomerModal
          onClose={() => setShowNewCustomer(false)}
          onCreated={(id) => {
            setCustomerId(id);
            setShowNewCustomer(false);
            qc.invalidateQueries({ queryKey: ["customers_min"] });
            qc.invalidateQueries({ queryKey: ["customers"] });
          }}
        />
      )}
    </div>
  );
}

type CustomerMin = { id: string; name: string; phone?: string | null; current_balance: number; credit_limit?: number };

function CustomerPicker({
  customers, value, onChange, onAddNew,
}: {
  customers: CustomerMin[];
  value: string;
  onChange: (id: string) => void;
  onAddNew: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const selected = customers.find((c) => c.id === value);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return customers.slice(0, 50);
    return customers
      .filter((c) => c.name.toLowerCase().includes(s) || (c.phone ?? "").toLowerCase().includes(s))
      .slice(0, 50);
  }, [customers, q]);

  return (
    <div className="relative">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="neu-input text-sm flex-1 flex items-center justify-between text-left"
        >
          <span className={selected ? "" : "text-muted-foreground"}>
            {selected
              ? `${selected.name}${selected.current_balance > 0 ? ` — owes ${money(selected.current_balance)}` : ""}`
              : "Walk-in customer"}
          </span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </button>
        <button
          type="button"
          onClick={onAddNew}
          className="neu-pressable px-3 flex items-center gap-1 text-xs font-semibold"
          title="Add new customer"
        >
          <UserPlus className="h-3.5 w-3.5" /> New
        </button>
      </div>
      {open && (
        <div className="absolute z-40 mt-1 left-0 right-0 neu bg-background p-2 max-h-72 overflow-y-auto shadow-xl">
          <div className="neu-inset-sm flex items-center gap-2 px-2 py-1.5 mb-2">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name or phone…"
              className="flex-1 bg-transparent outline-none text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => { onChange(""); setOpen(false); setQ(""); }}
            className="w-full text-left px-2 py-1.5 text-sm neu-pressable mb-1"
          >
            Walk-in customer
          </button>
          {filtered.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => { onChange(c.id); setOpen(false); setQ(""); }}
              className={`w-full text-left px-2 py-1.5 text-sm neu-pressable mb-1 ${c.id === value ? "text-primary font-semibold" : ""}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">{c.name}</span>
                {c.current_balance > 0 && (
                  <span className="text-[10px] text-[color:var(--warning)]">owes {money(c.current_balance)}</span>
                )}
              </div>
              {c.phone && <div className="text-[11px] text-muted-foreground">{c.phone}</div>}
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="text-xs text-center text-muted-foreground py-3">
              No matches.{" "}
              <button type="button" onClick={() => { setOpen(false); onAddNew(); }} className="text-primary font-semibold underline">
                Add new
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function NewCustomerModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [creditLimit, setCreditLimit] = useState("0");
  const [saving, setSaving] = useState(false);

  const isNetworkError = (err: unknown) => {
    const msg = (err as { message?: string })?.message ?? "";
    return /fetch|network|failed to fetch|load failed|timeout|networkerror/i.test(msg);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    const payload = {
      name: name.trim(),
      phone: phone.trim() || null,
      credit_limit: Number(creditLimit) || 0,
    };

    const goOffline = async () => {
      const tempId = await enqueuePendingCustomer(payload);
      await appendCachedCustomer({ id: tempId, ...payload, current_balance: 0 });
      toast.success("Offline — customer queued & will sync when online");
      onCreated(tempId);
    };

    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await goOffline();
        return;
      }
      const { data, error } = await supabase
        .from("customers")
        .insert({ ...payload, is_active: true })
        .select("id")
        .single();
      if (error) throw error;
      toast.success("Customer added");
      onCreated((data as { id: string }).id);
    } catch (err) {
      if (isNetworkError(err)) {
        await goOffline();
      } else {
        toast.error((err as Error).message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="neu bg-background w-full max-w-md p-6"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-primary" /> New customer
          </h2>
          <button onClick={onClose} className="neu-pressable p-2"><X className="h-4 w-4" /></button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Name *</label>
            <input required autoFocus className="neu-input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Phone</label>
            <input className="neu-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07XX…" />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Credit limit (KSh)</label>
            <input type="number" step="0.01" className="neu-input" value={creditLimit}
              onChange={(e) => setCreditLimit(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="neu-pressable px-4 py-2 text-sm">Cancel</button>
            <button type="submit" disabled={saving || !name.trim()}
              className="neu-success px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? "Saving…" : "Add customer"}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

function Row({ label, value, emphasize }: { label: string; value: string; emphasize?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={emphasize ? "font-bold text-primary" : "font-medium"}>{value}</span>
    </div>
  );
}

function QuickPay({ label, icon: Icon, onClick }: { label: string; icon: React.ComponentType<{ className?: string }>; onClick: () => void }) {
  return (
    <button onClick={onClick} className="neu-pressable py-2 flex flex-col items-center gap-1">
      <Icon className="h-4 w-4 text-primary" />
      <span>{label}</span>
    </button>
  );
}

