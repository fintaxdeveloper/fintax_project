import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../models/document_item.dart';
import '../../../authentication/models/user_model.dart';
import 'cash_screen.dart';

class CashEntriesScreen extends StatefulWidget {
  final UserModel user;
  final int month;
  final int year;
  final List<CashEntry> entries;
  final List<DocumentItem> docs;
  final ValueChanged<List<CashEntry>> onEntriesChanged;

  const CashEntriesScreen({
    super.key,
    required this.user,
    required this.month,
    required this.year,
    required this.entries,
    required this.docs,
    required this.onEntriesChanged,
  });

  @override
  State<CashEntriesScreen> createState() => _CashEntriesScreenState();
}

class _CashEntriesScreenState extends State<CashEntriesScreen> {
  String _filter = 'all'; // 'all', 'income', 'expense'

  static const _monthsDe = [
    'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
  ];
  static const _monthsEn = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final monthLabel = isDe ? _monthsDe[widget.month] : _monthsEn[widget.month];

        final filteredEntries = widget.entries.where((e) {
          if (_filter == 'income') return e.isIncome;
          if (_filter == 'expense') return !e.isIncome;
          return true;
        }).toList();

        final totalIncome = widget.entries.where((e) => e.isIncome).fold(0.0, (sum, e) => sum + e.amount);
        final totalExpense = widget.entries.where((e) => !e.isIncome).fold(0.0, (sum, e) => sum + e.amount);
        final netBalance = totalIncome - totalExpense;

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                // Header
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  child: Row(
                    children: [
                      GestureDetector(
                        onTap: () => Navigator.pop(context),
                        child: Container(
                          width: 42,
                          height: 42,
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(13),
                            border: Border.all(color: AppColors.border),
                            boxShadow: const [
                              BoxShadow(
                                color: Color(0x0A0A4B4E),
                                blurRadius: 8,
                                offset: Offset(0, 2),
                              ),
                            ],
                          ),
                          child: const Icon(
                            Icons.arrow_back_rounded,
                            color: AppColors.textPrimary,
                            size: 20,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isDe ? 'Kasseneinträge' : 'Cash Entries',
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 22,
                                fontWeight: FontWeight.w900,
                                letterSpacing: -0.4,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '$monthLabel ${widget.year}',
                              style: const TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: AppColors.emeraldBox,
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: const Icon(
                          Icons.format_list_bulleted_rounded,
                          color: AppColors.emeraldIcon,
                          size: 21,
                        ),
                      ),
                    ],
                  ),
                ),
                // Summary Card
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        colors: [Color(0xFF0A4B4E), Color(0xFF136E72)],
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                      ),
                      borderRadius: BorderRadius.circular(22),
                      boxShadow: const [
                        BoxShadow(
                          color: Color(0x1F0A4B4E),
                          blurRadius: 16,
                          offset: Offset(0, 6),
                        ),
                      ],
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceAround,
                      children: [
                        _summaryCol(
                          isDe ? 'Einnahmen' : 'Income',
                          '+${totalIncome.toStringAsFixed(2)} €',
                          AppColors.successLight,
                        ),
                        Container(width: 1, height: 36, color: Colors.white24),
                        _summaryCol(
                          isDe ? 'Ausgaben' : 'Expenses',
                          '-${totalExpense.toStringAsFixed(2)} €',
                          AppColors.errorLight,
                        ),
                        Container(width: 1, height: 36, color: Colors.white24),
                        _summaryCol(
                          isDe ? 'Saldo' : 'Balance',
                          '${netBalance >= 0 ? '+' : ''}${netBalance.toStringAsFixed(2)} €',
                          Colors.white,
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                // Filter Tabs
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Row(
                    children: [
                      _filterTab('all', isDe ? 'Alle (${widget.entries.length})' : 'All (${widget.entries.length})'),
                      const SizedBox(width: 8),
                      _filterTab('income', isDe ? 'Einnahmen' : 'Income'),
                      const SizedBox(width: 8),
                      _filterTab('expense', isDe ? 'Ausgaben' : 'Expenses'),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                // Entries List
                Expanded(
                  child: filteredEntries.isEmpty && widget.docs.isEmpty
                      ? Center(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              const Icon(
                                Icons.inbox_outlined,
                                color: AppColors.textTertiary,
                                size: 50,
                              ),
                              const SizedBox(height: 12),
                              Text(
                                isDe ? 'Keine Einträge gefunden.' : 'No entries found.',
                                style: const TextStyle(
                                  color: AppColors.textSecondary,
                                  fontSize: 15,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ],
                          ),
                        )
                      : ListView(
                          physics: const BouncingScrollPhysics(),
                          padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
                          children: [
                            for (int i = 0; i < filteredEntries.length; i++) ...[
                              _EntryCard(
                                entry: filteredEntries[i],
                                isDe: isDe,
                                onDelete: () {
                                  setState(() {
                                    widget.entries.remove(filteredEntries[i]);
                                    widget.onEntriesChanged(widget.entries);
                                  });
                                },
                              ),
                              const SizedBox(height: 10),
                            ],
                            if (_filter == 'all') ...[
                              for (final d in widget.docs) ...[
                                Container(
                                  padding: const EdgeInsets.all(14),
                                  decoration: BoxDecoration(
                                    color: AppColors.surface,
                                    borderRadius: BorderRadius.circular(16),
                                    border: Border.all(color: AppColors.border),
                                  ),
                                  child: Row(
                                    children: [
                                      Container(
                                        width: 38,
                                        height: 38,
                                        decoration: BoxDecoration(
                                          color: AppColors.emeraldBox,
                                          borderRadius: BorderRadius.circular(11),
                                        ),
                                        child: const Icon(
                                          Icons.receipt_long_rounded,
                                          color: AppColors.emeraldIcon,
                                          size: 20,
                                        ),
                                      ),
                                      const SizedBox(width: 12),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              d.originalFilename,
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: const TextStyle(
                                                color: AppColors.textPrimary,
                                                fontSize: 14,
                                                fontWeight: FontWeight.w700,
                                              ),
                                            ),
                                            const SizedBox(height: 2),
                                            Text(
                                              isDe ? 'Beleg-Dokument' : 'Receipt document',
                                              style: const TextStyle(
                                                color: AppColors.textSecondary,
                                                fontSize: 12,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                      if (d.totalAmount != null)
                                        Text(
                                          '${d.totalAmount!.toStringAsFixed(2)} €',
                                          style: const TextStyle(
                                            color: AppColors.textPrimary,
                                            fontSize: 14.5,
                                            fontWeight: FontWeight.w800,
                                          ),
                                        ),
                                    ],
                                  ),
                                ),
                                const SizedBox(height: 10),
                              ],
                            ],
                          ],
                        ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _summaryCol(String label, String value, Color textColor) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          label,
          style: TextStyle(
            color: Colors.white.withValues(alpha: 0.75),
            fontSize: 12,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 4),
        Text(
          value,
          style: TextStyle(
            color: textColor,
            fontSize: 15,
            fontWeight: FontWeight.w900,
          ),
        ),
      ],
    );
  }

  Widget _filterTab(String key, String label) {
    final active = _filter == key;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _filter = key),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 10),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? AppColors.primary : AppColors.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: active ? AppColors.primary : AppColors.border,
            ),
          ),
          child: Text(
            label,
            style: TextStyle(
              color: active ? Colors.white : AppColors.textSecondary,
              fontSize: 12.5,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      ),
    );
  }
}

class _EntryCard extends StatelessWidget {
  final CashEntry entry;
  final bool isDe;
  final VoidCallback onDelete;

  const _EntryCard({
    required this.entry,
    required this.isDe,
    required this.onDelete,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x080A4B4E),
            blurRadius: 8,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Row(
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: entry.isIncome ? AppColors.emeraldBox : AppColors.redBox,
              shape: BoxShape.circle,
            ),
            child: Icon(
              entry.isIncome ? Icons.arrow_downward_rounded : Icons.arrow_upward_rounded,
              color: entry.isIncome ? AppColors.emeraldIcon : AppColors.error,
              size: 20,
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  entry.title,
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 14.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  '${entry.createdAt.day}.${entry.createdAt.month}.${entry.createdAt.year}',
                  style: const TextStyle(
                    color: AppColors.textSecondary,
                    fontSize: 12,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                '${entry.isIncome ? '+' : '-'}${entry.amount.toStringAsFixed(2)} €',
                style: TextStyle(
                  color: entry.isIncome ? AppColors.emeraldIcon : AppColors.error,
                  fontSize: 15,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 4),
              GestureDetector(
                onTap: onDelete,
                child: const Icon(
                  Icons.delete_outline_rounded,
                  color: AppColors.textTertiary,
                  size: 18,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
