import 'package:flutter/material.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../localization.dart';
import '../../../authentication/models/user_model.dart';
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
                      ),
                      child: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary, size: 20),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      Tr.get('invoicesFromFinTax'),
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 20,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                physics: const BouncingScrollPhysics(),
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: [
                  // Top notification banner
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
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: AppColors.emeraldBox,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Text('FT', style: TextStyle(color: AppColors.emeraldIcon, fontWeight: FontWeight.w900, fontSize: 13)),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                isDe ? 'FinTax • vor wenigen Minuten' : 'FinTax • now',
                                style: const TextStyle(color: AppColors.textSecondary, fontSize: 11.5, fontWeight: FontWeight.w600),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                Tr.get('invoiceOverdue'),
                                style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5, fontWeight: FontWeight.w700),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  // Action needed accordion card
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
                                    Tr.get('actionNeeded'),
                                    style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800),
                                  ),
                                ),
                                Container(
                                  width: 22,
                                  height: 22,
                                  decoration: const BoxDecoration(color: AppColors.error, shape: BoxShape.circle),
                                  alignment: Alignment.center,
                                  child: const Text('2', style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w900)),
                                ),
                                const SizedBox(width: 8),
                                Icon(_actionNeededExpanded ? Icons.expand_less_rounded : Icons.expand_more_rounded, color: Colors.white70),
                              ],
                            ),
                          ),
                        ),
                        if (_actionNeededExpanded) ...[
                          Container(
                            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                            child: Column(
                              children: [
                                _actionRow('Reminder: R-2026-104', '1,190.00 € • 13 days overdue', const Color(0xFFDC2626)),
                                const SizedBox(height: 10),
                                _actionRow('Overdue: R-2026-118', '476.00 € • 4 days overdue', const Color(0xFFF59E0B)),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  // Still to pay green banner
                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: const Color(0xFF10B981),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          Tr.get('stillToPay'),
                          style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800),
                        ),
                        const Text(
                          '2,284.80 €',
                          style: TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w900),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 18),
                  // Filter tabs row
                  Row(
                    children: [
                      _filterTab(0, Tr.get('openCount')),
                      const SizedBox(width: 6),
                      _filterTab(1, Tr.get('overdueCount')),
                      const SizedBox(width: 6),
                      _filterTab(2, Tr.get('reminderCount')),
                      const SizedBox(width: 6),
                      _filterTab(3, Tr.get('paidCount')),
                    ],
                  ),
                  const SizedBox(height: 18),
                  GestureDetector(
                    onTap: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => InvoiceDetailScreen(
                            user: widget.user,
                            invoiceNumber: 'R-2026-129',
                            title: isDe ? 'Lohnbuchhaltung November 2026 (4 Mitarbeiter)' : 'Payroll November 2026 (4 employees)',
                            amount: '142.80 €',
                            date: '18/11/2026',
                            dueDate: '27/11/2026',
                            dueBadge: isDe ? 'Fällig in 3 Tagen' : 'due in 3 days',
                          ),
                        ),
                      );
                    },
                    child: InvoiceItemCardWidget(
                      title: isDe ? 'Lohnbuchhaltung November 2026 (4 Mitarbeiter)' : 'Payroll November 2026 (4 employees)',
                      subtitle: 'R-2026-129 • 18/11/2026',
                      amount: '142.80 €',
                      dueDateBadge: isDe ? 'Fällig in 3 Tagen' : 'due in 3 days',
                      badgeColor: AppColors.warning,
                      isDe: isDe,
                    ),
                  ),
                  InvoiceItemCardWidget(
                    title: isDe ? 'Buchhaltung November 2026' : 'Bookkeeping November 2026',
                    subtitle: 'R-2026-131 • 20/11/2026',
                    amount: '476.00 €',
                    dueDateBadge: isDe ? 'Fällig in 10 Tagen' : 'due in 10 days',
                    badgeColor: const Color(0xFF0284C7),
                    isDe: isDe,
                  ),
                  const SizedBox(height: 16),
                  Text(
                    Tr.get('paymentNotice'),
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 12,
                      height: 1.35,
                    ),
                  ),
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

  Widget _actionRow(String title, String subtitle, Color dotColor) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xFF581C87).withValues(alpha: 0.3),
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
                Text(title, style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w800)),
                const SizedBox(height: 2),
                Text(subtitle, style: const TextStyle(color: Colors.white70, fontSize: 12)),
              ],
            ),
          ),
          const Icon(Icons.expand_more_rounded, color: Colors.white70, size: 18),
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
            color: active ? const Color(0xFF0F172A) : AppColors.surface,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: active ? const Color(0xFF0F172A) : AppColors.border),
          ),
          child: Text(
            label,
            style: TextStyle(
              color: active ? Colors.white : AppColors.textSecondary,
              fontSize: 11,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      ),
    );
  }
}
