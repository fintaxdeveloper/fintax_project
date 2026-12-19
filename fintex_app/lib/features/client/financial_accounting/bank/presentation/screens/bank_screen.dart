
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../../../../../core/l10n/translations.dart';
import '../../../../../../core/theme/app_colors.dart';
import '../../../../authentication/models/user_model.dart';
import '../../logic/controllers/bank_controller.dart';
import '../widgets/bank_account_row_widget.dart';
import '../widgets/bank_add_account_sheet.dart';
import 'bank_account_months_screen.dart';

class BankScreen extends StatefulWidget {
  final UserModel user;
  final int month; // 0-11
  final int year;

  const BankScreen({
    super.key,
    required this.user,
    required this.month,
    required this.year,
  });

  @override
  State<BankScreen> createState() => _BankScreenState();
}

class _BankScreenState extends State<BankScreen> {
  static const _monthsEn = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  static const _monthsDe = [
    'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
  ];

  @override
  Widget build(BuildContext context) {
    final monthNum = widget.month.clamp(0, 11) + 1;
    final controller = Get.put(
      BankController(clientId: widget.user.id, month: monthNum, year: widget.year),
      tag: 'bank_${widget.user.id}_${widget.year}_$monthNum',
    );

    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final monthIdx = widget.month.clamp(0, 11);
        final monthLabel = isDe ? _monthsDe[monthIdx] : _monthsEn[monthIdx];

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: RefreshIndicator(
              onRefresh: controller.loadBankOverview,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
                children: [

                  // Header

                  Row(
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
                          ),
                          child: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary, size: 20),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Bank',
                              style: TextStyle(color: AppColors.textPrimary, fontSize: 22, fontWeight: FontWeight.w900),
                            ),
                            Text(
                              '$monthLabel ${widget.year}',
                              style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5, fontWeight: FontWeight.w600),
                            ),
                          ],
                        ),
                      ),

                      Container(
                        width: 42,
                        height: 42,
                        decoration: BoxDecoration(color: AppColors.blueBox, borderRadius: BorderRadius.circular(14)),
                        child: const Icon(Icons.account_balance_rounded, color: AppColors.blueIcon, size: 21),
                      ),
                    ],
                  ),

                  const SizedBox(height: 18),

                  // Main Card: Statements and receipts
                  Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(22),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          isDe ? 'Kontoauszüge und Belege' : 'Statements and receipts',
                          style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          isDe
                              ? 'Pro Konto: Auszug als PDF/CSV aus dem Online-Banking und Belege für Zahlungen von diesem Konto'
                              : 'Per account: statement as PDF/CSV from online banking and receipts for payments from this account',
                          style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5, height: 1.35),
                        ),
                        const SizedBox(height: 14),

                        // "+ Add bank" at top of card
                        ElevatedButton.icon(
                          onPressed: () async {
                            final added = await showBankAddAccountSheet(
                              context: context,
                              clientId: widget.user.id,
                              isDe: isDe,
                            );
                            if (added != null) {
                              controller.loadBankOverview();
                            }
                          },
                          icon: const Icon(Icons.add_rounded, size: 18),
                          label: Text(
                            isDe ? 'Bank hinzufügen' : 'Add bank',
                            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                          ),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.primary,
                            foregroundColor: Colors.white,
                            elevation: 0,
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          ),
                        ),

                        const SizedBox(height: 14),

                        // Uniform Bank Account Rows
                        Obx(() {
                          if (controller.isLoading.value && controller.data.value.accounts.isEmpty) {
                            return const Padding(
                              padding: EdgeInsets.all(20),
                              child: Center(child: CircularProgressIndicator(color: AppColors.primary)),
                            );
                          }
                          final accounts = controller.data.value.accounts;
                          if (accounts.isEmpty) {
                            final orphan = controller.data.value.unassignedStatements.length;
                            return Padding(
                              padding: const EdgeInsets.symmetric(vertical: 8),
                              child: Text(
                                isDe
                                    ? 'Noch kein Bankkonto hinterlegt. Bitte zuerst „Bank hinzufügen“.${orphan > 0 ? ' ($orphan Kontoauszug/-auszüge warten auf ein Konto.)' : ''}'
                                    : 'No bank account saved yet. Please tap "Add bank" first.${orphan > 0 ? ' ($orphan statement(s) waiting for an account.)' : ''}',
                                style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5),
                              ),
                            );
                          }
                          return Column(
                            children: [
                              for (final acc in accounts) ...[
                                BankAccountRowWidget(
                                  account: acc,
                                  isDe: isDe,
                                  onTapAccount: () => Navigator.push(
                                    context,
                                    MaterialPageRoute(
                                      builder: (_) => BankAccountMonthsScreen(
                                        user: widget.user,
                                        account: acc,
                                        controller: controller,
                                      ),
                                    ),
                                  ),
                                ),
                                const SizedBox(height: 10),
                              ],
                            ],
                          );
                        }),

                        const SizedBox(height: 4),
                        Text(
                          isDe
                              ? 'Konto ändern oder löschen? Das erledigt FinTax – schreiben Sie uns einfach.'
                              : 'Change or delete an account? FinTax does that – just let us know.',
                          style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
