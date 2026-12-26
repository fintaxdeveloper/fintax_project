import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:toastification/toastification.dart';
import 'core/theme/app_theme.dart';
import 'features/client/splash/presentation/screens/splash_screen.dart';
import 'localization.dart';
import 'services/push_service.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Firebase push (messages, questions, missing receipts from FinTax); app runs on without it
  await PushService.instance.init();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.dark,
    ),
  );
  runApp(const FinTaxApp());
}

class FinTaxApp extends StatefulWidget {
  const FinTaxApp({super.key});

  @override
  State<FinTaxApp> createState() => _FinTaxAppState();
}

class _FinTaxAppState extends State<FinTaxApp> {
  Locale _locale = const Locale('en');

  @override
  void initState() {
    super.initState();
    AppTranslations.languageNotifier.addListener(_onLanguageChanged);
  }

  @override
  void dispose() {
    AppTranslations.languageNotifier.removeListener(_onLanguageChanged);
    super.dispose();
  }

  void _onLanguageChanged() {
    final code = AppTranslations.currentLang;
    if (_locale.languageCode != code) {
      setState(() {
        _locale = Locale(code);
      });
    }
  }

  void changeLanguage(String languageCode) {
    AppTranslations.changeLanguage(languageCode);
    setState(() {
      _locale = Locale(languageCode);
    });
  }

  @override
  Widget build(BuildContext context) {
    // ToastificationWrapper: app-wide toasts (AppSnackbar) without a BuildContext
    return ToastificationWrapper(
      child: MaterialApp(
      title: AppTranslations.translate('appTitle', _locale.languageCode),
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light,
      locale: _locale,
      supportedLocales: const [
        Locale('en'),
        Locale('de'),
      ],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: const SplashScreen(),
      ),
    );
  }
}
