import { config } from "dotenv";
config({ path: ".env.local" });

// One-off: re-sort a financial year's invoice numbers to follow date order.
// Usage: npx tsx scripts/renumber-invoices.ts [FY]  (default: current FY)
async function main() {
  const m = await import("../src/lib/data");
  const { financialYear } = await import("../src/lib/invoice/numbering");
  const fy = process.argv[2] || financialYear(new Date());
  const result = await m.data.renumberInvoicesByDate(fy);
  console.log(`Renumbered FY ${fy}: ${result.changed.length} invoice(s) moved.`);
  for (const c of result.changed) {
    console.log(
      `  ${c.oldNo || "(new)"} -> ${c.invoiceNo} | ${c.invoiceDate} | ${c.customerName}`
    );
  }
  for (const e of result.errors) {
    console.warn(`  WARNING: ${e}`);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
