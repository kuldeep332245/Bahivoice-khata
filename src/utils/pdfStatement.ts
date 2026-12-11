import { Customer, ShopProfile, Transaction } from "../types/ledger";

export async function downloadCustomerPdfStatement(params: {
  shop: ShopProfile;
  customer: Customer;
  transactions: Transaction[];
  netBalance: number;
}) {
  const { jsPDF } = await import("jspdf");
  const { shop, customer, transactions, netBalance } = params;
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 44;

  // Header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 86, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(shop.shopName, 40, 36);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text(`${shop.shopAddress}  |  Mob: ${shop.mobile}`, 40, 54);
  doc.text(`Owner: ${shop.shopkeeperName}`, 40, 69);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text("CUSTOMER LEDGER STATEMENT", pageWidth - 40, 36, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`Generated: ${new Date().toLocaleDateString("en-IN")}`, pageWidth - 40, 54, {
    align: "right",
  });

  y = 112;

  // Customer info box
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(40, y, pageWidth - 80, 68, 6, 6, "FD");

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(`${customer.name}  (S/o ${customer.fatherName})`, 54, y + 24);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`Customer ID: ${customer.uniqueId}   |   Mobile: ${customer.mobile}`, 54, y + 44);

  // Net balance on right of customer box
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text("NET PENDING BALANCE", pageWidth - 54, y + 22, { align: "right" });

  doc.setFontSize(15);
  if (netBalance > 0) {
    doc.setTextColor(220, 38, 38);
    doc.text(`Rs. ${netBalance.toLocaleString("en-IN")} (DUE)`, pageWidth - 54, y + 45, {
      align: "right",
    });
  } else if (netBalance < 0) {
    doc.setTextColor(5, 150, 105);
    doc.text(
      `Rs. ${Math.abs(netBalance).toLocaleString("en-IN")} (ADVANCE)`,
      pageWidth - 54,
      y + 45,
      { align: "right" }
    );
  } else {
    doc.setTextColor(5, 150, 105);
    doc.text("Rs. 0 (SETTLED)", pageWidth - 54, y + 45, { align: "right" });
  }

  y += 92;

  // Table header
  doc.setFillColor(241, 245, 249);
  doc.rect(40, y, pageWidth - 80, 26, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);

  doc.text("DATE & TIME", 48, y + 17);
  doc.text("NOTES / NARRATION", 165, y + 17);
  doc.text("UDHAAR (+)", 365, y + 17, { align: "right" });
  doc.text("JAMA (-)", 450, y + 17, { align: "right" });
  doc.text("BALANCE", pageWidth - 48, y + 17, { align: "right" });

  y += 28;

  const chronological = [...transactions].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  let running = 0;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);

  for (const tx of chronological) {
    if (y > 760) {
      doc.addPage();
      y = 48;
    }
    running = tx.type === "UDHAAR" ? running + tx.amount : running - tx.amount;

    const dateStr = new Date(tx.createdAt).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    const note = (tx.narration || (tx.source === "VOICE" ? "Voice entry" : "Manual entry")).slice(
      0,
      34
    );

    doc.setTextColor(51, 65, 85);
    doc.text(dateStr, 48, y + 14);
    doc.text(note, 165, y + 14);

    if (tx.type === "UDHAAR") {
      doc.setTextColor(220, 38, 38);
      doc.text(`Rs. ${tx.amount.toLocaleString("en-IN")}`, 365, y + 14, { align: "right" });
      doc.setTextColor(148, 163, 184);
      doc.text("-", 450, y + 14, { align: "right" });
    } else {
      doc.setTextColor(148, 163, 184);
      doc.text("-", 365, y + 14, { align: "right" });
      doc.setTextColor(5, 150, 105);
      doc.text(`Rs. ${tx.amount.toLocaleString("en-IN")}`, 450, y + 14, { align: "right" });
    }

    doc.setTextColor(15, 23, 42);
    doc.text(`Rs. ${running.toLocaleString("en-IN")}`, pageWidth - 48, y + 14, {
      align: "right",
    });

    doc.setDrawColor(241, 245, 249);
    doc.line(40, y + 22, pageWidth - 40, y + 22);
    y += 24;
  }

  if (chronological.length === 0) {
    doc.setTextColor(100, 116, 139);
    doc.text("No transactions recorded yet.", 48, y + 18);
  }

  doc.save(`${customer.uniqueId}_${customer.name.replace(/\s+/g, "_")}_Ledger.pdf`);
}
