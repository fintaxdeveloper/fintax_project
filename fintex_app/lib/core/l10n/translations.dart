import 'package:flutter/material.dart';
import '../../localization.dart';

/// Backward-compatible facade over [AppTranslations] in `lib/localization.dart`
/// so every widget in the app shares the single global language state.
class Tr {
  Tr._();

  static ValueNotifier<String> get languageNotifier =>
      AppTranslations.languageNotifier;

  static String get currentLang => AppTranslations.currentLang;

  static void setLanguage(String lang) {
    AppTranslations.changeLanguage(lang);
  }

  static String get(String key) {
    return AppTranslations.translate(key);
  }
}
