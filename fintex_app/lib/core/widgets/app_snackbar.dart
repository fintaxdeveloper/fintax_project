import 'package:flutter/material.dart';
import 'package:toastification/toastification.dart';
import '../l10n/translations.dart';
import '../theme/app_colors.dart';

/// App-wide toast messages (toastification, minimal style).
///
/// The title follows the app language (German / English); pass the message
/// already in the right language, e.g. `AppSnackbar.tr('Saved', 'Gespeichert')`.
/// The toast is shown through the ToastificationWrapper in main.dart, so it also
/// works after an async gap when the calling screen is already closed.
class AppSnackbar {
  AppSnackbar._();

  static bool get isGerman => Tr.currentLang == 'de';

  /// Text for the current app language.
  static String tr(String en, String de) => isGerman ? de : en;

  static void success(BuildContext context, String message, {String? title}) {
    _show(ToastificationType.success, title ?? tr('Success', 'Erfolgreich'), message, AppColors.success);
  }

  static void error(BuildContext context, String message, {String? title}) {
    _show(ToastificationType.error, title ?? tr('Error', 'Fehler'), message, AppColors.error);
  }

  static void info(BuildContext context, String message, {String? title}) {
    _show(ToastificationType.info, title ?? tr('Info', 'Hinweis'), message, AppColors.primary);
  }

  static void warning(BuildContext context, String message, {String? title}) {
    _show(ToastificationType.warning, title ?? tr('Warning', 'Achtung'), message, AppColors.warning);
  }

  static void _show(ToastificationType type, String title, String message, Color color) {
    final text = message.trim();
    toastification.show(
      type: type,
      style: ToastificationStyle.minimal,
      primaryColor: color,
      alignment: Alignment.topCenter,
      autoCloseDuration: Duration(seconds: type == ToastificationType.error ? 5 : 4),
      showProgressBar: false,
      dragToClose: true,
      title: Text(
        title,
        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: AppColors.textPrimary),
      ),
      description: text.isEmpty
          ? null
          : Text(
              text,
              style: const TextStyle(fontSize: 13, color: AppColors.textSecondary),
            ),
    );
  }
}
