import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../authentication/models/user_model.dart';
import '../../models/fintax_invoice_model.dart';
import '../../../../../services/api_service.dart';
import '../widgets/invoice_item_card.dart';
import 'invoice_detail_screen.dart';

class InvoicesFromFinTaxScreen extends StatefulWidget {
  final UserModel user;
  const InvoicesFromFinTaxScreen({super.key, required this.user});

  @override
  State<InvoicesFromFinTaxScreen> createState() => _InvoicesFromFinTaxScreenState();
}

class _InvoicesFromFinTaxScreenState extends State<InvoicesFromFinTaxScreen> {
  int _selectedFilterTab = 0; // 0: Open, 1: Overdue, 2: Reminder, 3: Paid
  bool _actionNeededExpanded = true;
  bool _isLoading = true;
  String? _error;
  FinTaxInvoicesSummary? _summary;

  @override
  void initState() {
    super.initState();
    _fetchInvoices();
  }

  Future<void> _fetchInvoices() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });

    try {
      var summary = await ApiService.getFinTaxInvoices(clientId: widget.user.id);
      if (summary == null || summary.invoices.isEmpty) {
        // Auto-seed demo invoices if table is empty
        summary = await ApiService.seedFinTaxDemoInvoices(clientId: widget.user.id);
      }

      if (mounted) {
        setState(() {
          _summary = summary;
          _isLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _isLoading = false;
        });
      }
    }
  }

  Color _parseHex(String hex, {Color fallback = const Color(0xFF374151)}) {
    try {
      final clean = hex.replaceAll('#', '').trim();
      if (clean.length == 6) {
        return Color(int.parse('FF$clean', radix: 16));
      } else if (clean.length == 8) {
        return Color(int.parse(clean, radix: 16));
      }
      return fallback;
    } catch (_) {
      return fallback;
    }
  }

  List<FinTaxInvoice> _getFilteredInvoices() {
    if (_summary == null) return [];
    switch (_selectedFilterTab) {
      case 0:
        return _summary!.invoices.where((i) => i.computedStatus == 'OPEN').toList();
      case 1:
        return _summary!.invoices.where((i) => i.computedStatus == 'OVERDUE').toList();
      case 2:
        return _summary!.invoices.where((i) => i.computedStatus == 'REMINDER').toList();
      case 3:
        return _summary!.invoices.where((i) => i.computedStatus == 'PAID').toList();
      default:
        return _summary!.invoices;
    }
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                // Top App Bar with back and DE | EN toggle
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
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
                          ),
                          child: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary, size: 20),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          isDe ? 'Rechnungen von FinTax' : 'Invoices from FinTax',
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 19,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                      // DE | EN Toggle Pill
                      Container(
                        decoration: BoxDecoration(
                          color: const Color(0xFF1E293B),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            GestureDetector(
                              onTap: () => AppTranslations.changeLanguage('de'),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                decoration: BoxDecoration(
                                  color: isDe ? Colors.white : Colors.transparent,
                                  borderRadius: BorderRadius.circular(18),
                                ),
                                child: Text(
                                  'DE',
                                  style: TextStyle(
                                    color: isDe ? Colors.black : Colors.white60,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                              ),
                            ),
                            GestureDetector(
                              onTap: () => AppTranslations.changeLanguage('en'),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                decoration: BoxDecoration(
                                  color: !isDe ? Colors.white : Colors.transparent,
                                  borderRadius: BorderRadius.circular(18),
                                ),
                                child: Text(
                                  'EN',
                                  style: TextStyle(
                                    color: !isDe ? Colors.black : Colors.white60,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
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
                  child: _isLoading
                      ? const Center(
                          child: CircularProgressIndicator(color: AppColors.emeraldIcon),
                        )
                      : _error != null
                          ? Center(
                              child: Padding(
                                padding: const EdgeInsets.all(24),
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    const Icon(Icons.error_outline_rounded, color: AppColors.error, size: 40),
                                    const SizedBox(height: 12),
                                    Text(
                                      _error!,
                                      textAlign: TextAlign.center,
                                      style: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
                                    ),
                                    const SizedBox(height: 16),
                                    ElevatedButton(
                                      onPressed: _fetchInvoices,
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: AppColors.primary,
                                        foregroundColor: Colors.white,
                                      ),
                                      child: Text(isDe ? 'Wiederholen' : 'Retry'),
                                    ),
                                  ],
                                ),
                              ),
                            )
                          : RefreshIndicator(
                              onRefresh: _fetchInvoices,
                              color: AppColors.emeraldIcon,
                              child: ListView(
                                physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
                                padding: const EdgeInsets.symmetric(horizontal: 16),
                                children: [
                                  // Top notification banner
                                  if (_summary?.topNotification != null) ...[
                                    Container(
                                      padding: const EdgeInsets.all(16),
                                      decoration: BoxDecoration(
                                        color: AppColors.surface,
                                        borderRadius: BorderRadius.circular(18),
                                        border: Border.all(color: AppColors.border),
                                      ),
                                      child: Row(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Container(
                                            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
                                            decoration: BoxDecoration(
                                              color: const Color(0xFF064E3B),
                                              borderRadius: BorderRadius.circular(10),
                                            ),
                                            child: const Text(
                                              'FT',
                                              style: TextStyle(
                                                color: Color(0xFF34D399),
                                                fontWeight: FontWeight.w900,
                                                fontSize: 13,
                                              ),
                                            ),
                                          ),
                                          const SizedBox(width: 12),
                                          Expanded(
                                            child: Column(
                                              crossAxisAlignment: CrossAxisAlignment.start,
                                              children: [
                                                Text(
                                                  isDe
                                                      ? (_summary!.topNotification!['time_ago_de'] ?? 'FinTax • gerade eben')
                                                      : (_summary!.topNotification!['time_ago_en'] ?? 'FinTax • now'),
                                                  style: const TextStyle(color: AppColors.textSecondary, fontSize: 11.5, fontWeight: FontWeight.w600),
                                                ),
                                                const SizedBox(height: 3),
                                                Text(
                                                  isDe
                                                      ? (_summary!.topNotification!['title_de'] ?? '')
                                                      : (_summary!.topNotification!['title_en'] ?? ''),
                                                  style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5, fontWeight: FontWeight.w700),
                                                ),
                                              ],
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    const SizedBox(height: 14),
                                  ],

                                  // Action needed accordion card
                                  if ((_summary?.actionNeeded.length ?? 0) > 0) ...[
                                    Container(
                                      decoration: BoxDecoration(
                                        color: const Color(0xFF7F1D1D),
                                        borderRadius: BorderRadius.circular(20),
                                        border: Border.all(color: const Color(0xFF991B1B)),
                                      ),
                                      child: Column(
                                        children: [
                                          InkWell(
                                            onTap: () => setState(() => _actionNeededExpanded = !_actionNeededExpanded),
                                            borderRadius: BorderRadius.circular(20),
                                            child: Padding(
                                              padding: const EdgeInsets.all(16),
                                              child: Row(
                                                children: [
                                                  const Icon(Icons.notifications_active_rounded, color: Colors.white, size: 20),
                                                  const SizedBox(width: 10),
                                                  Expanded(
                                                    child: Text(
                                                      isDe ? 'Handlung erforderlich' : 'Action needed',
                                                      style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800),
                                                    ),
                                                  ),
                                                  Container(
                                                    width: 22,
                                                    height: 22,
                                                    decoration: const BoxDecoration(color: Color(0xFFDC2626), shape: BoxShape.circle),
                                                    alignment: Alignment.center,
                                                    child: Text(
                                                      '${_summary!.actionNeeded.length}',
                                                      style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w900),
                                                    ),
                                                  ),
                                                  const SizedBox(width: 8),
                                                  Icon(
                                                    _actionNeededExpanded ? Icons.expand_less_rounded : Icons.expand_more_rounded,
                                                    color: Colors.white70,
                                                  ),
                                                ],
                                              ),
                                            ),
                                          ),
                                          if (_actionNeededExpanded) ...[
                                            Container(
                                              padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                                              child: Column(
                                                children: _summary!.actionNeeded.map((inv) {
                                                  final isReminder = inv.computedStatus == 'REMINDER';
                                                  final dotColor = isReminder ? const Color(0xFFEF4444) : const Color(0xFFF59E0B);
                                                  final prefix = isReminder
                                                      ? (isDe ? 'Mahnung' : 'Reminder')
                                                      : (isDe ? 'Überfällig' : 'Overdue');
                                                  final title = '$prefix: ${inv.invoiceNumber}';
                                                  final subtitle = '${inv.amount.toStringAsFixed(2)} € • ${inv.getBadgeLabel(isDe)}';

                                                  return Padding(
                                                    padding: const EdgeInsets.only(bottom: 8),
                                                    child: InkWell(
                                                      onTap: () => _openDetail(inv),
                                                      borderRadius: BorderRadius.circular(12),
                                                      child: _actionRow(title, subtitle, dotColor),
                                                    ),
                                                  );
                                                }).toList(),
                                              ),
                                            ),
                                          ],
                                        ],
                                      ),
                                    ),
                                    const SizedBox(height: 14),
                                  ],

                                  // Still to pay green banner
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 18),
                                    decoration: BoxDecoration(
                                      color: const Color(0xFF10B981),
                                      borderRadius: BorderRadius.circular(20),
                                      boxShadow: [
                                        BoxShadow(
                                          color: const Color(0xFF10B981).withValues(alpha: 0.25),
                                          blurRadius: 16,
                                          offset: const Offset(0, 4),
                                        ),
                                      ],
                                    ),
                                    child: Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Text(
                                          isDe ? 'Noch zu zahlen' : 'Still to pay',
                                          style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800),
                                        ),
                                        Text(
                                          '${(_summary?.stillToPay ?? 0.0).toStringAsFixed(2)} €',
                                          style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w900),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(height: 18),

                                  // Filter tabs row: Open | Overdue | Reminder | Paid
                                  Row(
                                    children: [
                                      _filterTab(0, isDe ? 'Offen\n${_summary?.countOpen ?? 0}' : 'Open\n${_summary?.countOpen ?? 0}'),
                                      const SizedBox(width: 6),
                                      _filterTab(1, isDe ? 'Überfällig\n${_summary?.countOverdue ?? 0}' : 'Overdue\n${_summary?.countOverdue ?? 0}'),
                                      const SizedBox(width: 6),
                                      _filterTab(2, isDe ? 'Mahnung\n${_summary?.countReminder ?? 0}' : 'Reminder\n${_summary?.countReminder ?? 0}'),
                                      const SizedBox(width: 6),
                                      _filterTab(3, isDe ? 'Bezahlt\n${_summary?.countPaid ?? 0}' : 'Paid\n${_summary?.countPaid ?? 0}'),
                                    ],
                                  ),
                                  const SizedBox(height: 16),

                                  // Reminder banner if viewing Reminder tab
                                  if (_selectedFilterTab == 2) ...[
                                    Container(
                                      padding: const EdgeInsets.all(14),
                                      margin: const EdgeInsets.only(bottom: 14),
                                      decoration: BoxDecoration(
                                        color: const Color(0xFF7F1D1D).withValues(alpha: 0.6),
                                        borderRadius: BorderRadius.circular(14),
                                        border: Border.all(color: const Color(0xFF991B1B)),
                                      ),
                                      child: Text(
                                        isDe
                                            ? 'Mahnung: Die Rechnung ist mehr als 7 Tage überfällig. Bitte zahlen Sie umgehend.'
                                            : 'Reminder: the invoice is more than 7 days overdue. Please pay immediately.',
                                        style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 13, fontWeight: FontWeight.w600),
                                      ),
                                    ),
                                  ],

                                  // Invoices list under current tab
                                  ..._getFilteredInvoices().map((inv) {
                                    return GestureDetector(
                                      onTap: () => _openDetail(inv),
                                      child: InvoiceItemCardWidget(
                                        title: inv.title,
                                        subtitle: '${inv.invoiceNumber} • ${inv.invoiceDate}',
                                        amount: '${inv.amount.toStringAsFixed(2)} €',
                                        dueDateBadge: inv.getBadgeLabel(isDe),
                                        badgeColor: _parseHex(inv.badgeBgColor),
                                        badgeTextColor: _parseHex(inv.badgeTextColor, fallback: Colors.white),
                                        isDe: isDe,
                                      ),
                                    );
                                  }),

                                  if (_getFilteredInvoices().isEmpty)
                                    Container(
                                      padding: const EdgeInsets.all(24),
                                      alignment: Alignment.center,
                                      child: Text(
                                        isDe ? 'Keine Rechnungen in diesem Status' : 'No invoices in this status',
                                        style: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
                                      ),
                                    ),

                                  const SizedBox(height: 16),

                                  // Bottom disclaimer note
                                  Text(
                                    isDe
                                        ? 'Sobald Ihre Zahlung bei uns eingeht, markieren wir die Rechnung als bezahlt. Dies dauert in der Regel 1 bis 3 Werktage.'
                                        : 'As soon as your payment reaches us, we mark the invoice as paid. This usually takes 1 to 3 working days.',
                                    style: const TextStyle(
                                      color: AppColors.textSecondary,
                                      fontSize: 12,
                                      height: 1.4,
                                    ),
                                  ),
                                  const SizedBox(height: 16),

                                  // Demo admin link
                                  GestureDetector(
                                    onTap: _openAdminDemoSheet,
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(vertical: 8),
                                      child: Text(
                                        isDe ? 'Demo: FinTax Admin-Ansicht öffnen' : 'Demo: open FinTax admin view',
                                        style: const TextStyle(
                                          color: Color(0xFF38BDF8),
                                          fontSize: 13,
                                          fontWeight: FontWeight.w700,
                                          decoration: TextDecoration.underline,
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 32),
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

  void _openDetail(FinTaxInvoice inv) async {
    final updated = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => InvoiceDetailScreen(
          user: widget.user,
          invoice: inv,
        ),
      ),
    );
    if (updated == true) {
      _fetchInvoices();
    }
  }

  void _openAdminDemoSheet() {
    final isDe = AppTranslations.currentLang == 'de';
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF1E293B),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            final invoices = _summary?.invoices ?? [];

            return SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          isDe ? 'FinTax Admin Demo Steuerung' : 'FinTax Admin Demo Controls',
                          style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w900),
                        ),
                        IconButton(
                          icon: const Icon(Icons.close_rounded, color: Colors.white60),
                          onPressed: () => Navigator.pop(ctx),
                        ),
                      ],
                    ),
                    Text(
                      isDe
                          ? 'Kunde kann Rechnungen nicht als bezahlt markieren. Hier als Admin Status umschalten:'
                          : 'Clients cannot mark invoices as paid. Switch status here as Admin:',
                      style: const TextStyle(color: Colors.white70, fontSize: 12),
                    ),
                    const SizedBox(height: 14),
                    Flexible(
                      child: ListView(
                        shrinkWrap: true,
                        children: invoices.map((inv) {
                          return Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            decoration: BoxDecoration(
                              color: const Color(0xFF0F172A),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text('${inv.invoiceNumber} • ${inv.amount.toStringAsFixed(2)} €',
                                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13)),
                                      Text('Status: ${inv.computedStatus}',
                                          style: TextStyle(
                                            color: inv.isPaid ? const Color(0xFF34D399) : const Color(0xFFFCD34D),
                                            fontSize: 11,
                                            fontWeight: FontWeight.w600,
                                          )),
                                    ],
                                  ),
                                ),
                                Switch(
                                  value: inv.isPaid,
                                  activeColor: const Color(0xFF10B981),
                                  onChanged: (val) async {
                                    await ApiService.markFinTaxInvoicePaid(inv.id, val);
                                    Navigator.pop(ctx);
                                    _fetchInvoices();
                                  },
                                ),
                              ],
                            ),
                          );
                        }).toList(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton(
                        onPressed: () async {
                          Navigator.pop(ctx);
                          await ApiService.seedFinTaxDemoInvoices(clientId: widget.user.id);
                          _fetchInvoices();
                          if (mounted) {
                            AppSnackbar.success(context, isDe ? 'Demo-Daten zurückgesetzt' : 'Demo data reset');
                          }
                        },
                        style: OutlinedButton.styleFrom(
                          foregroundColor: Colors.white,
                          side: const BorderSide(color: Color(0xFF38BDF8)),
                        ),
                        child: Text(isDe ? 'Demo-Rechnungen zurücksetzen' : 'Reset Demo Invoices'),
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  Widget _actionRow(String title, String subtitle, Color dotColor) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xFF581C87).withValues(alpha: 0.35),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          Container(width: 8, height: 8, decoration: BoxDecoration(color: dotColor, shape: BoxShape.circle)),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800)),
                const SizedBox(height: 2),
                Text(subtitle, style: const TextStyle(color: Colors.white70, fontSize: 11.5)),
              ],
            ),
          ),
          const Icon(Icons.chevron_right_rounded, color: Colors.white70, size: 20),
        ],
      ),
    );
  }

  Widget _filterTab(int index, String label) {
    final active = _selectedFilterTab == index;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _selectedFilterTab = index),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? const Color(0xFF1E293B) : AppColors.surface,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: active ? const Color(0xFF38BDF8) : AppColors.border),
          ),
          child: Text(
            label,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: active ? Colors.white : AppColors.textSecondary,
              fontSize: 11,
              fontWeight: FontWeight.w700,
              height: 1.25,
            ),
          ),
        ),
      ),
    );
  }
}
