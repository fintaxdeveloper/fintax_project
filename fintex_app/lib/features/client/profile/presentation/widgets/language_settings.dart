import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../localization.dart';

class LanguageSettings extends StatelessWidget {
  const LanguageSettings({super.key});

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, currentLanguage, child) {
        return Column(
          children: [
            // ignore: deprecated_member_use
            RadioListTile<String>(
              title: const Text(
                'English',
                style: TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                ),
              ),
              activeColor: AppColors.primary,
              value: 'en',
              // ignore: deprecated_member_use
              groupValue: currentLanguage,
              // ignore: deprecated_member_use
              onChanged: (value) {
                if (value != null) {
                  AppTranslations.changeLanguage(value);
                }
              },
            ),
            const Divider(height: 1),
            // ignore: deprecated_member_use
            RadioListTile<String>(
              title: const Text(
                'Deutsch',
                style: TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                ),
              ),
              activeColor: AppColors.primary,
              value: 'de',
              // ignore: deprecated_member_use
              groupValue: currentLanguage,
              // ignore: deprecated_member_use
              onChanged: (value) {
                if (value != null) {
                  AppTranslations.changeLanguage(value);
                }
              },
            ),
          ],
        );
      },
    );
  }
}
