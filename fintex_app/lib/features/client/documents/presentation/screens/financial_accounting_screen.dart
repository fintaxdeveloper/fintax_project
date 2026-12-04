import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../models/document_item.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../../models/folder_config.dart';
// New Bank flow (#bank -> tap account -> #konto months with AI check). The old documents/bank_screen.dart had no months screen.
import '../../../financial_accounting/bank/presentation/screens/bank_screen.dart' as bank;
import 'cash_screen.dart';

/// Clean & Modern Financial Accounting hub screen where the client chooses the
/// accounting month and whether to submit Bank or Cash documents.
class FinancialAccountingScreen extends StatefulWidget {
  final UserModel user;

  const FinancialAccountingScreen({super.key, required this.user});

  @override
  State<FinancialAccountingScreen> createState() =>
      _FinancialAccountingScreenState();
}

class _FinancialAccountingScreenState extends State<FinancialAccountingScreen> {
  static const _monthsEn = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  static const _monthsDe = [
    'Januar',
    'Februar',
    'März',
    'April',
    'Mai',
    'Juni',
    'Juli',
    'August',
    'September',
    'Oktober',
    'November',
    'Dezember',
  ];

  late int _month; // 0-11
  late int _year;
  List<DocumentItem> _docs = [];
  double? _dbCashBalance;
  bool _dbCashNegative = false;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _month = now.month - 1;
    _year = now.year;
    _loadDocs();
  }

  Future<void> _loadDocs() async {
    setState(() => _loading = true);
    final results = await Future.wait([
      ApiService.fetchClientDocuments(clientId: widget.user.id),
      ApiService.fetchCashMonthSummary(
        clientId: widget.user.id,
        month: _month + 1,
        year: _year,
      ),
    ]);
    if (!mounted) return;
    final all = results[0] as List<DocumentItem>;
    final cashSummary = results[1] as Map<String, dynamic>?;
    setState(() {
      _docs = all
          .where((d) => d.category == FolderConfig.financialAccounting.categoryKey)
          .toList();
      if (cashSummary != null && cashSummary['closingBalance'] is num) {
        _dbCashBalance = (cashSummary['closingBalance'] as num).toDouble();
        _dbCashNegative = cashSummary['hasNegativeCash'] == true;
      } else {
        _dbCashBalance = null;
        _dbCashNegative = false;
      }
      _loading = false;
    });
  }

  Future<void> _refreshCashSummaryOnly() async {
    final cashSummary = await ApiService.fetchCashMonthSummary(
      clientId: widget.user.id,
      month: _month + 1,
      year: _year,
    );
    if (!mounted) return;
    setState(() {
      if (cashSummary != null && cashSummary['closingBalance'] is num) {
        _dbCashBalance = (cashSummary['closingBalance'] as num).toDouble();
        _dbCashNegative = cashSummary['hasNegativeCash'] == true;
      } else {
        _dbCashBalance = null;
        _dbCashNegative = false;
      }
    });
  }

  void _prevMonth() {
    setState(() {
      if (_month == 0) {
        _month = 11;
        _year -= 1;
      } else {
        _month -= 1;
      }
    });
    _refreshCashSummaryOnly();
  }

  void _nextMonth() {
    setState(() {
      if (_month == 11) {
        _month = 0;
        _year += 1;
      } else {
        _month += 1;
      }
    });
    _refreshCashSummaryOnly();
  }

  List<DocumentItem> get _monthDocs {
    final mm = (_month + 1).toString().padLeft(2, '0');
    final prefix = '$_year-$mm';
    final dotSuffix = '.$mm.$_year';
    return _docs.where((d) {
      final name = d.originalFilename.toLowerCase();
      final date = d.date.toLowerCase();
      return name.startsWith(prefix) ||
          date.startsWith(prefix) ||
          date.contains(dotSuffix);
    }).toList();
  }

  bool get _hasBankStatement {
    return _monthDocs.any((d) {
      final lower = d.originalFilename.toLowerCase();
      return lower.contains('kontoauszug') || lower.contains('statement');
    });
  }

  int get _bankReceiptsCount {
    return _monthDocs.where((d) {
      final lower = d.originalFilename.toLowerCase();
      final isStatement =
          lower.contains('kontoauszug') || lower.contains('statement');
      final isCash =
          lower.contains('kasse') ||
          lower.contains('bar') ||
          lower.contains('cash') ||
          lower.contains('z-bon') ||
          lower.contains('z_bon');
      return !isStatement && !isCash;
    }).length;
  }

  double get _cashBalance {
    double sum = 0;
    for (final d in _monthDocs) {
      final lower = d.originalFilename.toLowerCase();
      final isCash =
          lower.contains('kasse') ||
          lower.contains('bar') ||
          lower.contains('cash') ||
          lower.contains('z-bon') ||
          lower.contains('z_bon');
      if (isCash && d.totalAmount != null) {
        sum += d.totalAmount!;
      }
    }
    return sum;
  }

  Future<void> _openChannel({required bool isBank}) async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => isBank
            ? bank.BankScreen(
                user: widget.user,
                month: _month,
                year: _year,
              )
            : CashScreen(
                user: widget.user,
                month: _month,
                year: _year,
                initialDocs: _monthDocs,
              ),
      ),
    );
    _loadDocs();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final monthLabel = isDe ? _monthsDe[_month] : _monthsEn[_month];
        final hasStatement = _hasBankStatement;
        final receiptCount = _bankReceiptsCount;
        final cashBal = _dbCashBalance ?? _cashBalance;

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: RefreshIndicator(
              color: AppColors.primary,
              backgroundColor: AppColors.surface,
              onRefresh: _loadDocs,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
                children: [
                  _buildTopBar(isDe),
                  const SizedBox(height: 18),
                  _buildMonthSelector(monthLabel, isDe),
                  const SizedBox(height: 22),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: Text(
                      isDe
                          ? 'Wie wurde bezahlt? Wählen Sie aus, wofür Sie Belege einreichen möchten.'
                          : 'How was it paid? Choose what you want to submit documents for.',
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 14.5,
                        fontWeight: FontWeight.w500,
                        height: 1.4,
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  _ChannelCard(
                    icon: Icons.account_balance_rounded,
                    iconBoxColor: AppColors.blueBox,
                    iconColor: AppColors.blueIcon,
                    title: 'Bank',
                    subtitle: isDe
                        ? 'Kontoauszüge und Belege per Überweisung, Karte oder Lastschrift'
                        : 'Bank statements and receipts paid by transfer, card or direct debit',
                    badges: [
                      _StatusPill(
                        label: hasStatement
                            ? (isDe
                                  ? 'Kontoauszug hochgeladen'
                                  : 'Statement uploaded')
                            : (isDe ? 'Kontoauszug fehlt' : 'Statement missing'),
                        bgColor: hasStatement
                            ? AppColors.greenBox
                            : AppColors.warningLight,
                        borderColor: hasStatement
                            ? const Color(0xFFBBF7D0)
                            : const Color(0xFFFDE68A),
                        textColor: hasStatement
                            ? AppColors.greenIcon
                            : AppColors.warning,
                      ),
                      _StatusPill(
                        label: isDe
                            ? '$receiptCount Belege hochgeladen'
                            : '$receiptCount receipts uploaded',
                        bgColor: const Color(0xFFF1F5F9),
                        borderColor: const Color(0xFFE2E8F0),
                        textColor: AppColors.textSecondary,
                      ),
                    ],
                    onTap: () => _openChannel(isBank: true),
                  ),
                  const SizedBox(height: 14),
                  _ChannelCard(
                    icon: Icons.payments_rounded,
                    iconBoxColor: AppColors.emeraldBox,
                    iconColor: AppColors.emeraldIcon,
                    title: isDe ? 'Kasse' : 'Cash',
                    subtitle: isDe
                        ? 'Alles bar Bezahlte: Kassenbuch, Barbelege, Z-Bons'
                        : 'Everything paid in cash: cash book, cash receipts, Z reports',
                    badges: [
                      _StatusPill(
                        label: isDe
                            ? 'Bestand €${cashBal.toStringAsFixed(2)}'
                            : 'Balance €${cashBal.toStringAsFixed(2)}',
                        bgColor: _dbCashNegative ? AppColors.errorLight : AppColors.emeraldBox,
                        borderColor: _dbCashNegative ? const Color(0xFFFCA5A5) : const Color(0xFFA7F3D0),
                        textColor: _dbCashNegative ? AppColors.error : AppColors.emeraldIcon,
                      ),
                    ],
                    onTap: () => _openChannel(isBank: false),
                  ),
                  if (_loading) ...[
                    const SizedBox(height: 28),
                    const Center(
                      child: SizedBox(
                        width: 24,
                        height: 24,
                        child: CircularProgressIndicator(
                          strokeWidth: 2.5,
                          color: AppColors.primary,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildTopBar(bool isDe) {
    return Row(
      children: [
        GestureDetector(
          onTap: () => Navigator.of(context).pop(),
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
          child: Text(
            isDe ? 'Finanzbuchhaltung' : 'Financial accounting',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: AppColors.textPrimary,
              fontSize: 21,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.4,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildMonthSelector(String monthLabel, bool isDe) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0C0A4B4E),
            blurRadius: 14,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Row(
        children: [
          _MonthArrowButton(
            icon: Icons.chevron_left_rounded,
            onTap: _prevMonth,
          ),
          Expanded(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  '$monthLabel $_year',
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 17,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.2,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  isDe ? 'Belege für diesen Monat' : 'Documents for this month',
                  style: const TextStyle(
                    color: AppColors.textSecondary,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
          _MonthArrowButton(
            icon: Icons.chevron_right_rounded,
            onTap: _nextMonth,
          ),
        ],
      ),
    );
  }
}

class _MonthArrowButton extends StatelessWidget {
  final IconData icon;
  final VoidCallback onTap;

  const _MonthArrowButton({required this.icon, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.primaryLight,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          width: 42,
          height: 42,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
          ),
          child: Icon(icon, color: AppColors.primary, size: 22),
        ),
      ),
    );
  }
}

class _ChannelCard extends StatelessWidget {
  final IconData icon;
  final Color iconBoxColor;
  final Color iconColor;
  final String title;
  final String subtitle;
  final List<Widget> badges;
  final VoidCallback onTap;

  const _ChannelCard({
    required this.icon,
    required this.iconBoxColor,
    required this.iconColor,
    required this.title,
    required this.subtitle,
    required this.badges,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      borderRadius: BorderRadius.circular(22),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(22),
        child: Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(22),
            border: Border.all(color: AppColors.border),
            boxShadow: const [
              BoxShadow(
                color: Color(0x0C0A4B4E),
                blurRadius: 14,
                offset: Offset(0, 4),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  Container(
                    width: 54,
                    height: 54,
                    decoration: BoxDecoration(
                      color: iconBoxColor,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Icon(icon, color: iconColor, size: 26),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          title,
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 19,
                            fontWeight: FontWeight.w800,
                            letterSpacing: -0.2,
                          ),
                        ),
                        const SizedBox(height: 3),
                        Text(
                          subtitle,
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                            fontSize: 13,
                            fontWeight: FontWeight.w400,
                            height: 1.35,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  const Icon(
                    Icons.chevron_right_rounded,
                    color: AppColors.textTertiary,
                    size: 24,
                  ),
                ],
              ),
              if (badges.isNotEmpty) ...[
                const SizedBox(height: 16),
                Wrap(
                  spacing: 10,
                  runSpacing: 8,
                  children: badges,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _StatusPill extends StatelessWidget {
  final String label;
  final Color bgColor;
  final Color borderColor;
  final Color textColor;

  const _StatusPill({
    required this.label,
    required this.bgColor,
    required this.borderColor,
    required this.textColor,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: borderColor),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: textColor,
          fontSize: 12,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}
