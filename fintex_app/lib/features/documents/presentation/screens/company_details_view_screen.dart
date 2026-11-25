import 'package:flutter/material.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../localization.dart';
import '../../../authentication/models/user_model.dart';

class CompanyDetailsViewScreen extends StatelessWidget {
  final UserModel user;
  const CompanyDetailsViewScreen({super.key, required this.user});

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
                      isDe ? 'Firmendetails' : 'Company details',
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
                  Text(
                    isDe ? 'Unternehmensprofil' : 'Company profile',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 22,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 16),
                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(22),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Column(
                      children: [
                        _detailRow(isDe ? 'Firmenname' : 'Company name', 'Muster Gastro GmbH'),
                        const Divider(height: 24, color: AppColors.border),
                        _detailRow(isDe ? 'Rechtsform' : 'Legal form', 'GmbH / UG'),
                        const Divider(height: 24, color: AppColors.border),
                        _detailRow(isDe ? 'Situation' : 'Situation', isDe ? 'Neugründung' : 'New business'),
                        const Divider(height: 24, color: AppColors.border),
                        _detailRow(isDe ? 'Adresse' : 'Address', 'Hauptstraße 1, 63450 Hanau'),
                        const Divider(height: 24, color: AppColors.border),
                        _detailRow(isDe ? 'Branche' : 'Industry', isDe ? 'Restaurant / Hotel' : 'Restaurant / hotel'),
                        const Divider(height: 24, color: AppColors.border),
                        _detailRow(isDe ? 'Mitarbeiter geplant' : 'Employees planned', isDe ? 'Nein' : 'No'),
                      ],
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

  Widget _detailRow(String label, String value) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w600)),
        Text(value, style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5, fontWeight: FontWeight.w800)),
      ],
    );
  }
}
