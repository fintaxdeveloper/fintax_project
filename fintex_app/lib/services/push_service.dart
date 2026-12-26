import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:toastification/toastification.dart';

import '../localization.dart';
import 'api_service.dart';
import 'auth_service.dart';

/// Push notifications (Firebase Cloud Messaging).
///
/// FinTax sends a push when it writes a message, asks a question or needs a missing receipt.
/// - App closed / in background: Android shows the notification itself.
/// - App open: a toast is shown at the top.
/// Without android/app/google-services.json Firebase cannot start; the app then simply runs without push.
class PushService {
  PushService._();
  static final PushService instance = PushService._();

  bool _ready = false;
  String? _token;

  /// Call once in main() before runApp().
  Future<void> init() async {
    if (kIsWeb) return;
    try {
      await Firebase.initializeApp();
      _ready = true;
    } catch (e) {
      debugPrint('[Push] Firebase not configured (google-services.json missing?) – push off: $e');
      return;
    }

    final fm = FirebaseMessaging.instance;

    // App open: show the notification as a toast
    FirebaseMessaging.onMessage.listen((RemoteMessage m) {
      final title = m.notification?.title ?? 'FinTax';
      final body = m.notification?.body ?? '';
      toastification.show(
        type: ToastificationType.info,
        style: ToastificationStyle.flatColored,
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
        description: body.isEmpty ? null : Text(body),
        alignment: Alignment.topCenter,
        autoCloseDuration: const Duration(seconds: 6),
      );
    });

    // New token (reinstall, token rotation) -> tell the server again
    fm.onTokenRefresh.listen((t) {
      _token = t;
      _sendToken();
    });
  }

  /// Call after login and after the saved session was restored.
  Future<void> registerForCurrentUser() async {
    if (!_ready || !AuthService.instance.isLoggedIn) return;
    try {
      final fm = FirebaseMessaging.instance;
      // Android 13+ / iOS: ask the user once for permission to show notifications
      await fm.requestPermission(alert: true, badge: true, sound: true);
      _token = await fm.getToken();
      await _sendToken();
    } catch (e) {
      debugPrint('[Push] register failed: $e');
    }
  }

  Future<void> _sendToken() async {
    final t = _token;
    if (t == null || t.isEmpty || !AuthService.instance.isLoggedIn) return;
    final platform = Platform.isIOS ? 'ios' : 'android';
    await ApiService.registerPushToken(t, platform, AppTranslations.currentLang);
  }

  /// Call before logout (while the login token is still valid): this phone gets no more pushes for that user.
  Future<void> unregister(String? authToken) async {
    final t = _token;
    if (!_ready || t == null || t.isEmpty) return;
    try {
      await ApiService.unregisterPushToken(t, authToken);
      await FirebaseMessaging.instance.deleteToken();
    } catch (e) {
      debugPrint('[Push] unregister failed: $e');
    }
    _token = null;
  }
}
