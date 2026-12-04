import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../../../services/auth_service.dart';
import '../../../../client/authentication/presentation/screens/login_screen.dart';

class AdminAccountScreen extends StatefulWidget {
  const AdminAccountScreen({super.key});

  @override
  State<AdminAccountScreen> createState() => _AdminAccountScreenState();
}

class _AdminAccountScreenState extends State<AdminAccountScreen> {
  bool _pushAlerts = true;
  bool _twoFactorEnabled = true;
  bool _autoDatevSync = true;

  String _initials(String name) {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return 'AD';
    if (parts.length == 1) return parts.first.substring(0, parts.first.length >= 2 ? 2 : 1).toUpperCase();
    return '${parts[0][0]}${parts[1][0]}'.toUpperCase();
  }

  void _confirmLogout(bool isDe) {
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        title: Text(
          isDe ? 'Abmelden' : 'Sign Out',
          style: const TextStyle(fontWeight: FontWeight.w900),
        ),
        content: Text(
          isDe
              ? 'Möchten Sie sich wirklich vom Admin-Portal abmelden?'
              : 'Are you sure you want to sign out of the FinTax Admin portal?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(isDe ? 'Abbrechen' : 'Cancel'),
          ),
          ElevatedButton(
            onPressed: () {
              Navigator.pop(ctx);
              AuthService.instance.logout();
              Navigator.pushAndRemoveUntil(
                context,
                MaterialPageRoute(builder: (_) => const LoginScreen()),
                (route) => false,
              );
            },
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.error,
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
            child: Text(isDe ? 'Abmelden' : 'Sign Out'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final currentUser = AuthService.instance.currentUser;
    final adminName = (currentUser?.name.isNotEmpty == true)
        ? currentUser!.name
        : 'Dr. Michael von FinTax';
    final adminEmail = (currentUser?.email.isNotEmpty == true)
        ? currentUser!.email
        : 'admin@fintax.de';

    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

        return Scaffold(
          backgroundColor: AppColors.background,
          appBar: AppBar(
            backgroundColor: AppColors.surface,
            elevation: 0,
            scrolledUnderElevation: 0,
            automaticallyImplyLeading: false,
            title: Text(
              isDe ? 'Konto' : 'Account',
              style: const TextStyle(
                color: AppColors.textPrimary,
                fontSize: 18,
                fontWeight: FontWeight.w900,
              ),
            ),
            bottom: const PreferredSize(
              preferredSize: Size.fromHeight(1),
              child: Divider(height: 1, color: AppColors.borderLight),
            ),
          ),
          body: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              // 1. Profile Info Card
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: AppColors.borderLight),
                ),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 26,
                      backgroundColor: AppColors.primary,
                      child: Text(
                        _initials(adminName),
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 18,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            adminName,
                            style: const TextStyle(
                              color: AppColors.textPrimary,
                              fontSize: 16,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            adminEmail,
                            style: const TextStyle(
                              color: AppColors.textSecondary,
                              fontSize: 13,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: AppColors.primaryLight,
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              isDe ? 'Kanzlei Admin' : 'Admin',
                              style: const TextStyle(
                                color: AppColors.primary,
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),

              const SizedBox(height: 20),

              // 2. Settings Section
              _sectionHeader(isDe ? 'Einstellungen' : 'Settings'),
              const SizedBox(height: 8),

              Container(
                decoration: BoxDecoration(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: AppColors.borderLight),
                ),
                child: Column(
                  children: [
                    // Language Switcher
                    ListTile(
                      leading: const Icon(Icons.language_rounded, color: AppColors.primary),
                      title: Text(
                        isDe ? 'Sprache' : 'Language',
                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                      ),
                      subtitle: Text(
                        isDe ? 'Deutsch' : 'English',
                        style: const TextStyle(fontSize: 12),
                      ),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          // _langBtn('DE', isDe, () => AppTranslations.setLanguage('de')),
                          // const SizedBox(width: 4),
                          // _langBtn('EN', !isDe, () => AppTranslations.setLanguage('en')),
                        ],
                      ),
                    ),
                    const Divider(height: 1, color: AppColors.borderLight),

                    // 2FA Switch
                    SwitchListTile.adaptive(
                      secondary: const Icon(Icons.security_rounded, color: AppColors.primary),
                      title: Text(
                        isDe ? '2-Faktor-Authentifizierung' : 'Two-Factor Auth',
                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                      ),
                      subtitle: Text(
                        isDe ? 'E-Mail OTP' : 'Email OTP',
                        style: const TextStyle(fontSize: 12),
                      ),
                      value: _twoFactorEnabled,
                      activeColor: AppColors.primary,
                      onChanged: (v) {
                        setState(() => _twoFactorEnabled = v);
                        AppSnackbar.info(
                          context,
                          isDe ? '2FA aktualisiert' : '2FA updated',
                        );
                      },
                    ),
                    const Divider(height: 1, color: AppColors.borderLight),

                    // Push Alerts Switch
                    SwitchListTile.adaptive(
                      secondary: const Icon(Icons.notifications_outlined, color: AppColors.primary),
                      title: Text(
                        isDe ? 'Benachrichtigungen' : 'Notifications',
                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                      ),
                      subtitle: Text(
                        isDe ? 'Fristen & Alerts' : 'Deadline alerts',
                        style: const TextStyle(fontSize: 12),
                      ),
                      value: _pushAlerts,
                      activeColor: AppColors.primary,
                      onChanged: (v) => setState(() => _pushAlerts = v),
                    ),
                    const Divider(height: 1, color: AppColors.borderLight),

                    // DATEV Sync
                    SwitchListTile.adaptive(
                      secondary: const Icon(Icons.sync_rounded, color: AppColors.primary),
                      title: const Text(
                        'DATEV Auto-Sync',
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                      ),
                      subtitle: Text(
                        isDe ? 'Monatlicher Abgleich' : 'Monthly sync',
                        style: const TextStyle(fontSize: 12),
                      ),
                      value: _autoDatevSync,
                      activeColor: AppColors.primary,
                      onChanged: (v) => setState(() => _autoDatevSync = v),
                    ),
                  ],
                ),
              ),

              const SizedBox(height: 24),

              // 3. Logout Button
              ElevatedButton.icon(
                onPressed: () => _confirmLogout(isDe),
                icon: const Icon(Icons.logout_rounded, size: 18),
                label: Text(
                  isDe ? 'Abmelden' : 'Sign Out',
                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.error,
                  foregroundColor: Colors.white,
                  elevation: 0,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _sectionHeader(String title) {
    return Text(
      title,
      style: const TextStyle(
        color: AppColors.textSecondary,
        fontSize: 13,
        fontWeight: FontWeight.w700,
      ),
    );
  }

  Widget _langBtn(String code, bool active, VoidCallback onTap) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: active ? AppColors.primary : AppColors.background,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: active ? AppColors.primary : AppColors.borderLight,
          ),
        ),
        child: Text(
          code,
          style: TextStyle(
            color: active ? Colors.white : AppColors.textSecondary,
            fontSize: 12,
            fontWeight: FontWeight.w800,
          ),
        ),
      ),
    );
  }
}
