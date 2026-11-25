import 'package:flutter/material.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../models/document_item.dart';
import '../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import 'add_cash_entry_screen.dart';

class CashEntry {
  final String? id;
  final String title;
  final double amount;
  final bool isIncome;
  final DateTime createdAt;
  final String? category;
  final String? description;
  final bool? isGross;
  final String? vatRate;
  final String? receiptFilename;

  CashEntry({
    this.id,
    required this.title,
    required this.amount,
    required this.isIncome,
    required this.createdAt,
    this.category,
    this.description,
    this.isGross,
    this.vatRate,
    this.receiptFilename,
  });

  factory CashEntry.fromJson(Map<String, dynamic> json) {
    final rawAmt = json['amount'];
    final amt = rawAmt is num
        ? rawAmt.toDouble()
        : (double.tryParse(rawAmt?.toString() ?? '0') ?? 0.0);
    return CashEntry(
      id: json['id']?.toString(),
      title: (json['title'] ?? '').toString(),
      amount: amt,
      isIncome: json['is_income'] ?? json['isIncome'] ?? false,
      createdAt: json['entry_date'] != null
          ? DateTime.tryParse(json['entry_date'].toString()) ?? DateTime.now()
          : (json['created_at'] != null
              ? DateTime.tryParse(json['created_at'].toString()) ?? DateTime.now()
              : DateTime.now()),
      category: json['category']?.toString(),
      description: json['description']?.toString(),
      isGross: json['is_gross'] ?? json['isGross'],
      vatRate: json['vat_rate']?.toString() ?? json['vatRate']?.toString(),
      receiptFilename: json['receipt_filename']?.toString() ?? json['receiptFilename']?.toString(),
    );
  }
}

class CashScreen extends StatefulWidget {
  final UserModel user;
  final int month; // 0-11
  final int year;
  final List<DocumentItem> initialDocs;

  const CashScreen({
    super.key,
    required this.user,
    required this.month,
    required this.year,
    this.initialDocs = const [],
  });

  @override
  State<CashScreen> createState() => _CashScreenState();
}

class _CashScreenState extends State<CashScreen> {
  final List<CashEntry> _entries = [];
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
  void initState() {
    super.initState();
    _refreshEntries();
  }

  Future<void> _refreshEntries() async {
    final rows = await ApiService.fetchCashEntries(
      clientId: widget.user.id,
      month: widget.month + 1,
      year: widget.year,
    );
    if (!mounted || rows.isEmpty) return;
    final dbEntries = rows.map(CashEntry.fromJson).toList();
    final localOnly = _entries.where((e) => e.id == null).toList();
    setState(() {
      _entries
        ..clear()
        ..addAll(localOnly)
        ..addAll(dbEntries);
    });
  }

  Future<void> _deleteEntry(CashEntry entry) async {
    setState(() {
      _entries.remove(entry);
    });
    if (entry.id != null && entry.id!.isNotEmpty) {
      await ApiService.deleteCashEntry(entry.id!, clientId: widget.user.id);
    }
  }

  Future<void> _openEntryDialog({required bool isIncome}) async {
    final entry = await Navigator.push<CashEntry>(
      context,
      MaterialPageRoute(
        builder: (_) => AddCashEntryScreen(
          user: widget.user,
          isIncome: isIncome,
          month: widget.month + 1,
          year: widget.year,
        ),
      ),
    );

    if (entry != null && mounted) {
      setState(() {
        _entries.insert(0, entry);
        _filter = isIncome ? 'income' : 'expense';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final monthLabel = isDe ? _monthsDe[widget.month] : _monthsEn[widget.month];

        final incomeEntries = _entries.where((e) => e.isIncome).toList();
        final expenseEntries = _entries.where((e) => !e.isIncome).toList();

        final filteredEntries = _filter == 'income'
            ? incomeEntries
            : (_filter == 'expense' ? expenseEntries : _entries);

        double totalIncome = 0;
        double totalExpense = 0;
        for (var e in _entries) {
          if (e.isIncome) {
            totalIncome += e.amount;
          } else {
            totalExpense += e.amount;
          }
        }
        const double openingBalance = 500.00;
        final double closingBalance = openingBalance + totalIncome - totalExpense;

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                // Compact Header
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    border: const Border(bottom: BorderSide(color: AppColors.borderLight)),
                  ),
                  child: Row(
                    children: [
                      GestureDetector(
                        onTap: () => Navigator.pop(context),
                        child: Container(
                          width: 36,
                          height: 36,
                          decoration: BoxDecoration(
                            color: AppColors.background,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary, size: 18),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isDe ? 'Kassenbuch' : 'Cash Book',
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 16,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            Text(
                              '$monthLabel ${widget.year}',
                              style: const TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 11,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                // Content
                Expanded(
                  child: RefreshIndicator(
                    onRefresh: _refreshEntries,
                    child: ListView(
                      physics: const AlwaysScrollableScrollPhysics(
                        parent: BouncingScrollPhysics(),
                      ),
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      children: [
                        // Compact Summary Card
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceAround,
                            children: [
                              _summaryItem(
                                label: isDe ? 'Anfang' : 'Opening',
                                value: '${openingBalance.toStringAsFixed(2)} €',
                                color: AppColors.textPrimary,
                              ),
                              Container(width: 1, height: 20, color: AppColors.border),
                              _summaryItem(
                                label: isDe ? 'Einnahmen' : 'Income',
                                value: '+${totalIncome.toStringAsFixed(2)} €',
                                color: const Color(0xFF10B981),
                              ),
                              Container(width: 1, height: 20, color: AppColors.border),
                              _summaryItem(
                                label: isDe ? 'Ausgaben' : 'Expense',
                                value: '-${totalExpense.toStringAsFixed(2)} €',
                                color: const Color(0xFFEF4444),
                              ),
                              Container(width: 1, height: 20, color: AppColors.border),
                              _summaryItem(
                                label: isDe ? 'Bestand' : 'Balance',
                                value: '${closingBalance.toStringAsFixed(2)} €',
                                color: AppColors.primary,
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 10),
                        // Compact Action Buttons
                        Row(
                          children: [
                            Expanded(
                              child: ElevatedButton.icon(
                                onPressed: () => _openEntryDialog(isIncome: true),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: AppColors.emeraldBox,
                                  foregroundColor: AppColors.emeraldIcon,
                                  elevation: 0,
                                  padding: const EdgeInsets.symmetric(vertical: 8),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(10),
                                    side: BorderSide(color: AppColors.emeraldIcon.withOpacity(0.3)),
                                  ),
                                ),
                                icon: const Icon(Icons.add_circle_rounded, size: 15),
                                label: Text(
                                  isDe ? 'Einnahme' : 'Income',
                                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12),
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: ElevatedButton.icon(
                                onPressed: () => _openEntryDialog(isIncome: false),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: AppColors.redBox,
                                  foregroundColor: AppColors.error,
                                  elevation: 0,
                                  padding: const EdgeInsets.symmetric(vertical: 8),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(10),
                                    side: BorderSide(color: AppColors.error.withOpacity(0.3)),
                                  ),
                                ),
                                icon: const Icon(Icons.remove_circle_rounded, size: 15),
                                label: Text(
                                  isDe ? 'Ausgabe' : 'Expense',
                                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12),
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        // Compact Filter Tabs
                        Row(
                          children: [
                            _filterTab('all', isDe ? 'Alle (${_entries.length})' : 'All (${_entries.length})'),
                            const SizedBox(width: 6),
                            _filterTab('income', isDe ? 'Einnahmen (${incomeEntries.length})' : 'Income (${incomeEntries.length})'),
                            const SizedBox(width: 6),
                            _filterTab('expense', isDe ? 'Ausgaben (${expenseEntries.length})' : 'Expenses (${expenseEntries.length})'),
                          ],
                        ),
                        const SizedBox(height: 10),
                        // Compact Ledger Table
                        _CashLedgerTable(
                          entries: filteredEntries,
                          isDe: isDe,
                          monthLabel: monthLabel,
                          year: widget.year,
                          onDelete: _deleteEntry,
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _summaryItem({required String label, required String value, required Color color}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Text(
          label,
          style: const TextStyle(color: AppColors.textSecondary, fontSize: 9.5, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(color: color, fontSize: 11.5, fontWeight: FontWeight.w900),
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
          padding: const EdgeInsets.symmetric(vertical: 7),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? AppColors.primary : AppColors.surface,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: active ? AppColors.primary : AppColors.border),
          ),
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: active ? Colors.white : AppColors.textSecondary,
              fontSize: 11,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ),
    );
  }
}

class _CashLedgerTable extends StatelessWidget {
  final List<CashEntry> entries;
  final bool isDe;
  final String monthLabel;
  final int year;
  final Function(CashEntry) onDelete;

  const _CashLedgerTable({
    required this.entries,
    required this.isDe,
    required this.monthLabel,
    required this.year,
    required this.onDelete,
  });

  @override
  Widget build(BuildContext context) {
    final sorted = List.of(entries)..sort((a, b) => a.createdAt.compareTo(b.createdAt));

    double runningBalance = 500.00;
    double totalIncome = 0;
    double totalExpense = 0;

    final rows = <Widget>[];

    // Opening balance row
    rows.add(
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: const BoxDecoration(
          border: Border(bottom: BorderSide(color: AppColors.borderLight)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            Expanded(
              flex: 2,
              child: Text(
                isDe ? '01. Nov' : '01 Nov',
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 11, fontWeight: FontWeight.w700),
              ),
            ),
            Expanded(
              flex: 4,
              child: Text(
                isDe ? 'Anfangsbestand' : 'Opening balance',
                style: const TextStyle(color: AppColors.textPrimary, fontSize: 11.5, fontWeight: FontWeight.w800),
              ),
            ),
            Expanded(
              flex: 2,
              child: Text(
                '-',
                textAlign: TextAlign.right,
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 11),
              ),
            ),
            Expanded(
              flex: 2,
              child: Text(
                '-',
                textAlign: TextAlign.right,
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 11),
              ),
            ),
            Expanded(
              flex: 2,
              child: Text(
                '${runningBalance.toStringAsFixed(2)} €',
                textAlign: TextAlign.right,
                style: const TextStyle(color: AppColors.textPrimary, fontSize: 11.5, fontWeight: FontWeight.w900),
              ),
            ),
          ],
        ),
      ),
    );

    for (int i = 0; i < sorted.length; i++) {
      final e = sorted[i];
      if (e.isIncome) {
        totalIncome += e.amount;
        runningBalance += e.amount;
      } else {
        totalExpense += e.amount;
        runningBalance -= e.amount;
      }

      final dateStr = '${e.createdAt.day.toString().padLeft(2, '0')}.${e.createdAt.month.toString().padLeft(2, '0')}.';

      rows.add(
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: i.isEven ? Colors.transparent : AppColors.background.withOpacity(0.5),
            border: const Border(bottom: BorderSide(color: AppColors.borderLight)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Expanded(
                flex: 2,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      dateStr,
                      style: const TextStyle(color: AppColors.textPrimary, fontSize: 11, fontWeight: FontWeight.w700),
                    ),
                    Text(
                      'K-${101 + i}',
                      style: const TextStyle(color: AppColors.textSecondary, fontSize: 9.5, fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
              ),
              Expanded(
                flex: 4,
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(
                            e.title,
                            style: const TextStyle(color: AppColors.textPrimary, fontSize: 11.5, fontWeight: FontWeight.w700),
                          ),
                          if (e.category != null && e.category!.isNotEmpty)
                            Text(
                              e.category!,
                              style: const TextStyle(color: AppColors.textSecondary, fontSize: 10),
                            ),
                        ],
                      ),
                    ),
                    GestureDetector(
                      onTap: () => onDelete(e),
                      child: Container(
                        padding: const EdgeInsets.all(4),
                        decoration: BoxDecoration(
                          color: const Color(0xFFEF4444).withOpacity(0.1),
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: const Icon(Icons.delete_outline_rounded, color: Color(0xFFEF4444), size: 14),
                      ),
                    ),
                  ],
                ),
              ),
              Expanded(
                flex: 2,
                child: Text(
                  e.isIncome ? '${e.amount.toStringAsFixed(2)} €' : '',
                  textAlign: TextAlign.right,
                  style: const TextStyle(color: Color(0xFF10B981), fontSize: 11.5, fontWeight: FontWeight.w800),
                ),
              ),
              Expanded(
                flex: 2,
                child: Text(
                  !e.isIncome ? '${e.amount.toStringAsFixed(2)} €' : '',
                  textAlign: TextAlign.right,
                  style: const TextStyle(color: Color(0xFFEF4444), fontSize: 11.5, fontWeight: FontWeight.w800),
                ),
              ),
              Expanded(
                flex: 2,
                child: Text(
                  '${runningBalance.toStringAsFixed(2)} €',
                  textAlign: TextAlign.right,
                  style: const TextStyle(color: AppColors.textPrimary, fontSize: 11.5, fontWeight: FontWeight.w800),
                ),
              ),
            ],
          ),
        ),
      );
    }

    // Totals row
    rows.add(
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: AppColors.background,
          border: const Border(bottom: BorderSide(color: AppColors.border)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            Expanded(
              flex: 6,
              child: Text(
                isDe ? 'Summen' : 'Totals',
                style: const TextStyle(color: AppColors.textPrimary, fontSize: 12, fontWeight: FontWeight.w900),
              ),
            ),
            Expanded(
              flex: 2,
              child: Text(
                '${totalIncome.toStringAsFixed(2)} €',
                textAlign: TextAlign.right,
                style: const TextStyle(color: Color(0xFF10B981), fontSize: 12, fontWeight: FontWeight.w900),
              ),
            ),
            Expanded(
              flex: 2,
              child: Text(
                '${totalExpense.toStringAsFixed(2)} €',
                textAlign: TextAlign.right,
                style: const TextStyle(color: Color(0xFFEF4444), fontSize: 12, fontWeight: FontWeight.w900),
              ),
            ),
            Expanded(
              flex: 2,
              child: Text(
                '-',
                textAlign: TextAlign.right,
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
              ),
            ),
          ],
        ),
      ),
    );

    // Closing balance row
    rows.add(
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: const BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.vertical(bottom: Radius.circular(14)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            Expanded(
              flex: 8,
              child: Text(
                isDe ? 'Endbestand' : 'Closing Balance',
                style: const TextStyle(color: AppColors.textPrimary, fontSize: 12, fontWeight: FontWeight.w900),
              ),
            ),
            Expanded(
              flex: 4,
              child: Text(
                '${runningBalance.toStringAsFixed(2)} €',
                textAlign: TextAlign.right,
                style: const TextStyle(color: AppColors.primary, fontSize: 12.5, fontWeight: FontWeight.w900),
              ),
            ),
          ],
        ),
      ),
    );

    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(color: Color(0x060A4B4E), blurRadius: 6, offset: Offset(0, 2)),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Table header row
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: AppColors.background,
              borderRadius: const BorderRadius.vertical(top: Radius.circular(14)),
              border: Border.all(color: AppColors.border),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                Expanded(
                  flex: 2,
                  child: Text(isDe ? 'Datum / Beleg' : 'Date / Voucher', style: const TextStyle(color: AppColors.textSecondary, fontSize: 10.5, fontWeight: FontWeight.w800)),
                ),
                Expanded(
                  flex: 4,
                  child: Text(isDe ? 'Buchungstext' : 'Description', style: const TextStyle(color: AppColors.textSecondary, fontSize: 10.5, fontWeight: FontWeight.w800)),
                ),
                Expanded(
                  flex: 2,
                  child: Text(isDe ? 'Einnahme €' : 'Receipts €', textAlign: TextAlign.right, style: const TextStyle(color: AppColors.textSecondary, fontSize: 10.5, fontWeight: FontWeight.w800)),
                ),
                Expanded(
                  flex: 2,
                  child: Text(isDe ? 'Ausgabe €' : 'Payments €', textAlign: TextAlign.right, style: const TextStyle(color: AppColors.textSecondary, fontSize: 10.5, fontWeight: FontWeight.w800)),
                ),
                Expanded(
                  flex: 2,
                  child: Text(isDe ? 'Bestand €' : 'Balance €', textAlign: TextAlign.right, style: const TextStyle(color: AppColors.textSecondary, fontSize: 10.5, fontWeight: FontWeight.w800)),
                ),
              ],
            ),
          ),
          ...rows,
        ],
      ),
    );
  }
}

