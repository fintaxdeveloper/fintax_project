import 'package:flutter/material.dart';
import '../../../../../../core/theme/app_colors.dart';
import '../../../../documents/presentation/screens/cash_screen.dart' show CashEntry;

class CashKassenbuchTableWidget extends StatelessWidget {
  final List<CashEntry> entries;
  final double openingBalance;
  final double totalIncome;
  final double totalExpense;
  final int pageNum;
  final String monthLabel;
  final int year;
  final bool isDe;
  final void Function(CashEntry) onDelete;
  final void Function(CashEntry)? onViewReceipt;

  const CashKassenbuchTableWidget({
    super.key,
    required this.entries,
    required this.openingBalance,
    required this.totalIncome,
    required this.totalExpense,
    required this.pageNum,
    required this.monthLabel,
    required this.year,
    required this.isDe,
    required this.onDelete,
    this.onViewReceipt,
  });

  static const _tabularStyle = [FontFeature.tabularFigures()];

  @override
  Widget build(BuildContext context) {
    final List<Widget> rows = [];
    double runningBalance = openingBalance;

    // Opening Balance Row
    rows.add(
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        decoration: const BoxDecoration(
          color: Color(0xFFF8FAFC),
          border: Border(bottom: BorderSide(color: AppColors.borderLight)),
        ),
        child: Row(
          children: [
            Container(
              width: 52,
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
              decoration: BoxDecoration(
                color: AppColors.primary.withValues(alpha: 0.08),
                borderRadius: BorderRadius.circular(6),
              ),
              child: Text(
                isDe ? 'ÜB' : 'OPEN',
                textAlign: TextAlign.center,
                style: const TextStyle(
                  color: AppColors.primary,
                  fontSize: 10,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                isDe ? 'Anfangsbestand (Übertrag)' : 'Opening Balance (Carried Forward)',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
            const SizedBox(width: 8),
            Text(
              '${_formatAmount(openingBalance)} €',
              style: const TextStyle(
                color: AppColors.textPrimary,
                fontSize: 12.5,
                fontWeight: FontWeight.w900,
                fontFeatures: _tabularStyle,
              ),
            ),
          ],
        ),
      ),
    );

    // Transaction Rows
    for (int i = 0; i < entries.length; i++) {
      final e = entries[i];
      runningBalance += e.isIncome ? e.amount : -e.amount;
      final dateStr =
          '${e.createdAt.day.toString().padLeft(2, '0')}.${e.createdAt.month.toString().padLeft(2, '0')}.';
      final voucher = 'K-${101 + i}';
      final skrTag = (e.skr03Account != null && e.skr03Account!.isNotEmpty)
          ? 'SKR03 ${e.skr03Account}${e.buCode != null && e.buCode!.isNotEmpty ? ' · BU ${e.buCode}' : ''}'
          : '';
      final isNegativeBalance = runningBalance < -0.005;
      final hasReceipt = (e.receiptFilename != null && e.receiptFilename!.isNotEmpty) ||
          (e.receiptDocumentId != null && e.receiptDocumentId!.isNotEmpty);

      rows.add(
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
          decoration: BoxDecoration(
            color: i.isEven ? AppColors.surface : const Color(0xFFFAFBFD),
            border: const Border(bottom: BorderSide(color: AppColors.borderLight)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Col 1: Date & Voucher badge
              SizedBox(
                width: 52,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      dateStr,
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                        fontFeatures: _tabularStyle,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                      decoration: BoxDecoration(
                        color: AppColors.background,
                        borderRadius: BorderRadius.circular(4),
                        border: Border.all(color: AppColors.borderLight),
                      ),
                      child: Text(
                        voucher,
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 9.5,
                          fontWeight: FontWeight.w700,
                          fontFeatures: _tabularStyle,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 10),

              // Col 2: Description + Metadata Badges
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      e.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                        height: 1.25,
                      ),
                    ),
                    if ((e.category != null && e.category!.isNotEmpty) ||
                        skrTag.isNotEmpty ||
                        hasReceipt) ...[
                      const SizedBox(height: 5),
                      Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        children: [
                          if (e.category != null && e.category!.isNotEmpty)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                              decoration: BoxDecoration(
                                color: AppColors.background,
                                borderRadius: BorderRadius.circular(4),
                              ),
                              child: Text(
                                e.category!,
                                style: const TextStyle(
                                  color: AppColors.textSecondary,
                                  fontSize: 10,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          if (skrTag.isNotEmpty)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                              decoration: BoxDecoration(
                                color: e.needsReview
                                    ? AppColors.warningLight
                                    : AppColors.primary.withValues(alpha: 0.08),
                                borderRadius: BorderRadius.circular(4),
                              ),
                              child: Text(
                                skrTag,
                                style: TextStyle(
                                  color: e.needsReview ? AppColors.warning : AppColors.primary,
                                  fontSize: 10,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          if (hasReceipt) _buildReceiptBadge(e),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(width: 10),

              // Col 3: Amount + Running Balance + Delete
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 115),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Flexible(
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            alignment: Alignment.centerRight,
                            child: Text(
                              '${e.isIncome ? '+' : '-'}${_formatAmount(e.amount)} €',
                              style: TextStyle(
                                color: e.isIncome ? const Color(0xFF059669) : const Color(0xFFDC2626),
                                fontSize: 13,
                                fontWeight: FontWeight.w900,
                                fontFeatures: _tabularStyle,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 5),
                        GestureDetector(
                          onTap: () => onDelete(e),
                          child: Icon(
                            Icons.delete_outline_rounded,
                            color: AppColors.error.withValues(alpha: 0.65),
                            size: 15,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 3),
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerRight,
                      child: Text(
                        '${isDe ? 'Bestand' : 'Bal'}: ${_formatAmount(runningBalance)} €',
                        style: TextStyle(
                          color: isNegativeBalance ? AppColors.error : AppColors.textSecondary,
                          fontSize: 10.5,
                          fontWeight: FontWeight.w700,
                          fontFeatures: _tabularStyle,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      );
    }

    final isClosingNegative = runningBalance < -0.005;

    // Totals Row
    rows.add(
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        decoration: const BoxDecoration(
          color: AppColors.background,
          border: Border(
            top: BorderSide(color: AppColors.border),
            bottom: BorderSide(color: AppColors.borderLight),
          ),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              isDe ? 'Summen' : 'Totals',
              style: const TextStyle(color: AppColors.textPrimary, fontSize: 12.5, fontWeight: FontWeight.w900),
            ),
            const SizedBox(width: 8),
            Flexible(
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerRight,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      '+${_formatAmount(totalIncome)} €',
                      style: const TextStyle(
                        color: Color(0xFF059669),
                        fontSize: 12.5,
                        fontWeight: FontWeight.w900,
                        fontFeatures: _tabularStyle,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Text(
                      '-${_formatAmount(totalExpense)} €',
                      style: const TextStyle(
                        color: Color(0xFFDC2626),
                        fontSize: 12.5,
                        fontWeight: FontWeight.w900,
                        fontFeatures: _tabularStyle,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );

    // Closing Balance Row
    rows.add(
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: isClosingNegative
              ? AppColors.redBox.withValues(alpha: 0.5)
              : AppColors.primary.withValues(alpha: 0.07),
          border: const Border(bottom: BorderSide(color: AppColors.border)),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              isDe ? 'Endbestand' : 'Closing Balance',
              style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5, fontWeight: FontWeight.w900),
            ),
            Text(
              '${_formatAmount(runningBalance)} €',
              style: TextStyle(
                color: isClosingNegative ? AppColors.error : AppColors.primary,
                fontSize: 15,
                fontWeight: FontWeight.w900,
                fontFeatures: _tabularStyle,
              ),
            ),
          ],
        ),
      ),
    );

    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
        boxShadow: const [BoxShadow(color: Color(0x0A0A4B4E), blurRadius: 12, offset: Offset(0, 4))],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Header
          Container(
            padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
            decoration: const BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
              border: Border(bottom: BorderSide(color: AppColors.borderLight)),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isDe ? 'Kassenbuch' : 'Cash Book',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 17,
                        fontWeight: FontWeight.w900,
                        letterSpacing: -0.3,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      isDe
                          ? 'Hauptkasse · $monthLabel $year'
                          : 'Main Cash · $monthLabel $year',
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: AppColors.background,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: AppColors.borderLight),
                  ),
                  child: Text(
                    isDe ? 'Blatt $pageNum' : 'Sheet #$pageNum',
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 11.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            ),
          ),

          // Column Bar
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            decoration: const BoxDecoration(
              color: AppColors.background,
              border: Border(bottom: BorderSide(color: AppColors.border)),
            ),
            child: Row(
              children: [
                SizedBox(
                  width: 52,
                  child: Text(
                    isDe ? 'Datum' : 'Date',
                    style: const TextStyle(color: AppColors.textSecondary, fontSize: 11, fontWeight: FontWeight.w800),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    isDe ? 'Buchungstext & Beleg' : 'Description & Receipt',
                    style: const TextStyle(color: AppColors.textSecondary, fontSize: 11, fontWeight: FontWeight.w800),
                  ),
                ),
                Text(
                  isDe ? 'Betrag / Bestand' : 'Amount / Balance',
                  style: const TextStyle(color: AppColors.textSecondary, fontSize: 11, fontWeight: FontWeight.w800),
                ),
              ],
            ),
          ),

          ...rows,

          // Signatures
          Container(
            padding: const EdgeInsets.fromLTRB(14, 18, 14, 14),
            decoration: const BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.vertical(bottom: Radius.circular(16)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(height: 1, color: AppColors.border),
                      const SizedBox(height: 6),
                      Text(
                        isDe ? 'Kassenführer (Unterschrift)' : 'Cashier (Signature)',
                        style: const TextStyle(color: AppColors.textSecondary, fontSize: 10, fontWeight: FontWeight.w600),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(height: 1, color: AppColors.border),
                      const SizedBox(height: 6),
                      Text(
                        isDe ? 'Geprüft (Geschäftsführung)' : 'Approved (Management)',
                        style: const TextStyle(color: AppColors.textSecondary, fontSize: 10, fontWeight: FontWeight.w600),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildReceiptBadge(CashEntry e) {
    final fname = (e.receiptFilename ?? '').trim();
    final isPdf = fname.toLowerCase().endsWith('.pdf');
    return GestureDetector(
      onTap: onViewReceipt != null ? () => onViewReceipt!(e) : null,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(
          color: isPdf ? const Color(0xFFFEF2F2) : const Color(0xFFEFF6FF),
          borderRadius: BorderRadius.circular(5),
          border: Border.all(
            color: isPdf ? const Color(0xFFFECACA) : const Color(0xFFBFDBFE),
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              isPdf ? Icons.picture_as_pdf_rounded : Icons.image_rounded,
              size: 11,
              color: isPdf ? const Color(0xFFDC2626) : const Color(0xFF2563EB),
            ),
            const SizedBox(width: 3),
            Flexible(
              child: Text(
                fname.isNotEmpty ? fname : (isPdf ? 'PDF' : 'Image'),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: isPdf ? const Color(0xFFB91C1C) : const Color(0xFF1D4ED8),
                  fontSize: 10,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            const SizedBox(width: 3),
            Icon(
              Icons.visibility_outlined,
              size: 11,
              color: isPdf ? const Color(0xFFB91C1C) : const Color(0xFF1D4ED8),
            ),
          ],
        ),
      ),
    );
  }

  String _formatAmount(double amount) {
    final s = amount.abs().toStringAsFixed(2);
    final parts = s.split('.');
    final integerPart = parts[0].replaceAllMapped(RegExp(r'(\d{1,3})(?=(\d{3})+(?!\d))'), (m) => '${m[1]}.');
    final formatted = '$integerPart,${parts[1]}';
    return amount < 0 ? '-$formatted' : formatted;
  }
}
