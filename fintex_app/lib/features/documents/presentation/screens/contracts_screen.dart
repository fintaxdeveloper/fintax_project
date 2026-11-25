import 'package:flutter/material.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../localization.dart';
import '../../../authentication/models/user_model.dart';
import '../widgets/contract_card.dart';
import 'add_contract_screen.dart';
import 'contract_detail_screen.dart';

class ContractsScreen extends StatelessWidget {
  final UserModel user;
  const ContractsScreen({super.key, required this.user});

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
                      isDe ? 'Verträge' : 'Contracts',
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
                  // Add contract banner card
                  GestureDetector(
                    onTap: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => AddContractScreen(user: user)),
                      );
                    },
                    child: Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(22),
                        border: Border.all(color: AppColors.emeraldIcon, width: 1.5),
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
                          Container(
                            width: 48,
                            height: 48,
                            decoration: BoxDecoration(
                              color: AppColors.emeraldBox,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: const Icon(Icons.camera_alt_rounded, color: AppColors.emeraldIcon, size: 24),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  isDe ? 'Vertrag hinzufügen' : 'Add contract',
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontSize: 16,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  isDe ? 'Foto oder PDF, wir lesen die wichtigsten Details' : 'Photo or PDF, we read the key details',
                                  style: const TextStyle(
                                    color: AppColors.textSecondary,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const Icon(Icons.chevron_right_rounded, color: AppColors.textSecondary, size: 22),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 20),
                  ContractCardWidget(
                    title: 'Hausverwaltung Main GmbH',
                    subtitle: isDe ? 'Miete • 1.650,00 € monatlich' : 'Rent • 1,650.00 € monthly',
                    isDe: isDe,
                  ),
                  ContractCardWidget(
                    title: 'Küchentechnik Leasing AG',
                    subtitle: isDe ? 'Leasing • 389,00 € monatlich' : 'Leasing • 389.00 € monthly',
                    isDe: isDe,
                  ),
                  GestureDetector(
                    onTap: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => ContractDetailScreen(
                            user: user,
                            title: 'Gastro Versicherung AG',
                            category: 'Insurance',
                            amount: '1,104.00 € yearly',
                            start: '01/01/2023',
                            runsUntil: '30/01/2027',
                            noticePeriod: '3 months before expiry',
                            cancelNotice: isDe ? 'Kündigen bis: 31/12/2026 (Noch 37 Tage)' : 'Cancel by: 31/12/2026 (37 days left)',
                          ),
                        ),
                      );
                    },
                    child: ContractCardWidget(
                      title: 'Gastro Versicherung AG',
                      subtitle: isDe ? 'Versicherung • 1.104,00 € jährlich' : 'Insurance • 1,104.00 € yearly',
                      badgeText: isDe ? 'Kündigungsfrist bald' : 'Notice deadline soon',
                      badgeColor: const Color(0xFFD97706),
                      cancelDate: '31/12/2026',
                      isDe: isDe,
                    ),
                  ),
                  ContractCardWidget(
                    title: 'Telekom',
                    subtitle: isDe ? 'Telefon / Internet • 59,90 € monatlich' : 'Phone / internet • 59.90 € monthly',
                    isDe: isDe,
                  ),
                  const SizedBox(height: 16),
                  Text(
                    isDe ? 'Beendete Verträge' : 'Ended contracts',
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 12),
                  ContractCardWidget(
                    title: 'Kassensystem Cloud',
                    subtitle: isDe ? 'Software / Abo • 49,00 € monatlich' : 'Software / subscription • 49.00 € monthly',
                    badgeText: isDe ? 'Beendet' : 'Ended',
                    badgeColor: AppColors.textTertiary,
                    isEnded: true,
                    isDe: isDe,
                  ),
                  const SizedBox(height: 16),
                  Text(
                    isDe
                        ? 'Arbeitsverträge gehören in die Personalakte, Satzungen in die Firmendetails.'
                        : 'Employment contracts go to the employee file, the articles of association to company details.',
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
}
