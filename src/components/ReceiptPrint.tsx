import { useEffect } from "react";
import { money, qty, dateTime } from "@/lib/format";

export interface PrintableSale {
  receipt_no: string;
  created_at: string;
  total: number;
  amount_paid: number;
  balance_due: number;
  sale_type: string;
  payment_status: string;
  customers: { name: string } | null;
  branches: { name: string } | null;
  sale_items: { product_name: string; quantity: number; unit_price: number; subtotal: number }[];
  payments: { method: string; amount: number; reference: string | null }[];
}

/**
 * Renders a thermal-style receipt hidden from the screen but visible when the
 * page is printed. The parent triggers `window.print()` — the @media print
 * block hides the rest of the UI and shows only this receipt.
 */
export function ReceiptPrint({ sale }: { sale: PrintableSale }) {
  useEffect(() => {
    const id = "receipt-print-style";
    if (document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    style.textContent = `
      @media print {
        body * { visibility: hidden !important; }
        #receipt-print, #receipt-print * { visibility: visible !important; }
        #receipt-print {
          position: absolute !important;
          left: 0; top: 0; width: 80mm; padding: 4mm;
          color: #000; background: #fff; font-family: "Courier New", monospace;
        }
        @page { size: 80mm auto; margin: 0; }
      }
    `;
    document.head.appendChild(style);
  }, []);

  return (
    <div id="receipt-print" className="hidden print:block text-[12px] leading-tight">
      <div className="text-center mb-2">
        <div className="font-bold text-[14px]">SAPIEN FARMCARE</div>
        <div>{sale.branches?.name ?? ""}</div>
        <div>Sales Receipt</div>
      </div>
      <div className="border-t border-b border-black py-1 mb-2">
        <div>Receipt: {sale.receipt_no}</div>
        <div>Date: {dateTime(sale.created_at)}</div>
        <div>Customer: {sale.customers?.name ?? "Walk-in"}</div>
        <div>Type: {sale.sale_type.toUpperCase()}</div>
      </div>
      <table className="w-full mb-2">
        <thead>
          <tr className="border-b border-black">
            <th className="text-left">Item</th>
            <th className="text-right">Qty</th>
            <th className="text-right">Price</th>
            <th className="text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {sale.sale_items.map((it, i) => (
            <tr key={i}>
              <td>{it.product_name}</td>
              <td className="text-right">{qty(it.quantity)}</td>
              <td className="text-right">{money(it.unit_price)}</td>
              <td className="text-right">{money(it.subtotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="border-t border-black pt-1 space-y-0.5">
        <div className="flex justify-between font-bold">
          <span>TOTAL</span><span>{money(sale.total)}</span>
        </div>
        {sale.payments.map((p, i) => (
          <div key={i} className="flex justify-between">
            <span>{p.method.toUpperCase()}{p.reference ? ` (${p.reference})` : ""}</span>
            <span>{money(p.amount)}</span>
          </div>
        ))}
        {sale.balance_due > 0 && (
          <div className="flex justify-between font-bold">
            <span>BALANCE DUE</span><span>{money(sale.balance_due)}</span>
          </div>
        )}
      </div>
      <div className="text-center mt-3 text-[10px]">
        Thank you for your business!
      </div>
    </div>
  );
}
