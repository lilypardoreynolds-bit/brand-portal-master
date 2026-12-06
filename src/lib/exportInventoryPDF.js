// Inventory report as PDF (landscape). Uses the brand name and color from Brand Settings.
// Rows are grouped by warehouse, with a subtotal per warehouse and a grand total.

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return [120, 175, 134];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const money = (v) =>
  "$" + (Number(v) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (v) => (Number(v) || 0).toLocaleString("en-US");

const onHandOf = (i) => i.on_hand ?? i.current_stock ?? 0;
const reservedOf = (i) => i.reserved ?? 0;
const availableOf = (i) => Math.max(0, onHandOf(i) - reservedOf(i));
const valueOf = (i) => onHandOf(i) * (Number(i.unit_cost) || 0);

export async function exportInventoryPDF({ inventory = [], brandName = "", brandColor = "#78AF86", warehouseLabel = "All Warehouses" }) {
  const mod = await import("jspdf");
  const jsPDF = mod.jsPDF || mod.default;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "letter" });

  const BRAND = hexToRgb(brandColor);
  const PAGE_W = doc.internal.pageSize.getWidth();
  const PAGE_H = doc.internal.pageSize.getHeight();
  const M = 12;
  const today = new Date();
  const dateLabel = today.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

  // Columns: label, width (mm), align
  const cols = [
    { key: "product", label: "Product", w: 78, align: "left" },
    { key: "sku", label: "SKU", w: 34, align: "left" },
    { key: "location", label: "Location / Bin", w: 30, align: "left" },
    { key: "onHand", label: "On Hand", w: 20, align: "right" },
    { key: "reserved", label: "Reserved", w: 20, align: "right" },
    { key: "available", label: "Available", w: 20, align: "right" },
    { key: "unitCost", label: "Unit Cost", w: 24, align: "right" },
    { key: "value", label: "Value", w: 28.4, align: "right" },
  ];
  const tableW = cols.reduce((s, c) => s + c.w, 0);
  const x0 = M;
  const colX = [];
  cols.reduce((x, c, idx) => { colX[idx] = x; return x + c.w; }, x0);

  let y = 0;
  let page = 1;

  const header = () => {
    doc.setFillColor(...BRAND);
    doc.rect(0, 0, PAGE_W, 24, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text(`${brandName || "Brand"} — Inventory Report`, M, 11);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(`Warehouse: ${warehouseLabel}`, M, 18);
    doc.text(`Generated: ${dateLabel}`, PAGE_W - M, 18, { align: "right" });
    y = 32;
  };

  const footer = () => {
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text(`${brandName || "Brand"} · Inventory Report · ${dateLabel}`, M, PAGE_H - 6);
    doc.text(`Page ${page}`, PAGE_W - M, PAGE_H - 6, { align: "right" });
  };

  const newPage = () => {
    footer();
    doc.addPage();
    page += 1;
    header();
    tableHead();
  };

  const ensure = (h) => { if (y + h > PAGE_H - 14) newPage(); };

  const cellText = (text, idx, bold = false) => {
    const c = cols[idx];
    doc.setFont("helvetica", bold ? "bold" : "normal");
    let t = String(text ?? "");
    const maxW = c.w - 3;
    if (doc.getTextWidth(t) > maxW) {
      let base = t;
      while (base.length > 0 && doc.getTextWidth(base + "...") > maxW) base = base.slice(0, -1);
      t = base + "...";
    }
    if (c.align === "right") doc.text(t, colX[idx] + c.w - 1.5, y, { align: "right" });
    else doc.text(t, colX[idx] + 1.5, y);
  };

  const tableHead = () => {
    doc.setFillColor(241, 245, 249);
    doc.rect(x0, y - 4.5, tableW, 7, "F");
    doc.setTextColor(71, 85, 105);
    doc.setFontSize(8);
    cols.forEach((c, idx) => cellText(c.label.toUpperCase(), idx, true));
    y += 6;
  };

  // ---- Summary ----
  header();
  const totals = inventory.reduce(
    (t, i) => ({
      onHand: t.onHand + onHandOf(i),
      reserved: t.reserved + reservedOf(i),
      available: t.available + availableOf(i),
      value: t.value + valueOf(i),
    }),
    { onHand: 0, reserved: 0, available: 0, value: 0 }
  );
  const products = new Set(inventory.map((i) => i.product_id || i.product_name)).size;

  const cards = [
    ["Products", num(products)],
    ["Stock Lines", num(inventory.length)],
    ["Units On Hand", num(totals.onHand)],
    ["Units Reserved", num(totals.reserved)],
    ["Units Available", num(totals.available)],
    ["Inventory Value", money(totals.value)],
  ];
  const cardW = (tableW - 5 * 3) / 6;
  cards.forEach(([label, value], idx) => {
    const cx = x0 + idx * (cardW + 3);
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(cx, y, cardW, 16, 2, 2, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(label.toUpperCase(), cx + 3, y + 5.5);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(value, cx + 3, y + 12.5);
  });
  y += 24;

  // ---- Table grouped by warehouse ----
  const groups = {};
  inventory.forEach((i) => {
    const w = i.warehouse || "Own Warehouse";
    (groups[w] = groups[w] || []).push(i);
  });
  const groupNames = Object.keys(groups).sort((a, b) =>
    a === "Own Warehouse" ? -1 : b === "Own Warehouse" ? 1 : a.localeCompare(b)
  );

  if (inventory.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text("No inventory records for this selection.", x0, y + 4);
  } else {
    tableHead();
    groupNames.forEach((g) => {
      const rows = groups[g].slice().sort((a, b) => (a.product_name || "").localeCompare(b.product_name || ""));
      ensure(14);
      // Group title
      doc.setFillColor(...BRAND);
      doc.rect(x0, y - 4.5, tableW, 6.5, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(8.5);
      doc.setFont("helvetica", "bold");
      doc.text(g, x0 + 1.5, y);
      y += 6;

      let sub = { onHand: 0, reserved: 0, available: 0, value: 0 };
      rows.forEach((i, rIdx) => {
        ensure(6);
        if (rIdx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(x0, y - 4, tableW, 5.8, "F");
        }
        doc.setTextColor(30, 41, 59);
        doc.setFontSize(8);
        const low = (i.min_stock_level || 0) > 0 && onHandOf(i) <= (i.min_stock_level || 0);
        cellText(i.product_name + (low ? "  (low stock)" : ""), 0);
        cellText(i.sku || "—", 1);
        cellText(i.warehouse_location || "—", 2);
        cellText(num(onHandOf(i)), 3);
        cellText(num(reservedOf(i)), 4);
        cellText(num(availableOf(i)), 5);
        cellText(money(i.unit_cost), 6);
        cellText(money(valueOf(i)), 7);
        y += 5.8;
        sub = {
          onHand: sub.onHand + onHandOf(i),
          reserved: sub.reserved + reservedOf(i),
          available: sub.available + availableOf(i),
          value: sub.value + valueOf(i),
        };
      });

      ensure(8);
      doc.setDrawColor(203, 213, 225);
      doc.line(x0, y - 4, x0 + tableW, y - 4);
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(8);
      cellText(`Subtotal — ${g}`, 0, true);
      cellText(num(sub.onHand), 3, true);
      cellText(num(sub.reserved), 4, true);
      cellText(num(sub.available), 5, true);
      cellText(money(sub.value), 7, true);
      y += 8;
    });

    // Grand total
    ensure(10);
    doc.setFillColor(15, 23, 42);
    doc.rect(x0, y - 4.8, tableW, 7.5, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9);
    cellText("TOTAL", 0, true);
    cellText(num(totals.onHand), 3, true);
    cellText(num(totals.reserved), 4, true);
    cellText(num(totals.available), 5, true);
    cellText(money(totals.value), 7, true);
    y += 10;

    ensure(8);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text("Value = units on hand x unit cost. Available = on hand - reserved.", x0, y);
  }

  footer();
  const safeBrand = (brandName || "brand").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();
  const stamp = today.toISOString().split("T")[0];
  doc.save(`${safeBrand}-inventory-${stamp}.pdf`);
}
