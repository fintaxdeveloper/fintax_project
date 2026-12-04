import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../models/admin_dashboard_model.dart';

class SettingsScreen extends StatelessWidget {
  final AdminClientItem client;
  final bool isDe;

  const SettingsScreen({
    super.key,
    required this.client,
    required this.isDe,
  });

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        title: Text(
          isDe ? 'Einstellungen — ${client.name}' : 'Settings — ${client.name}',
          style: const TextStyle(color: AppColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w900),
        ),
        iconTheme: const IconThemeData(color: AppColors.textPrimary),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            _settingTile(Icons.notifications_outlined, isDe ? 'Mandanten-Benachrichtigungen' : 'Client Notifications', true),
            const SizedBox(height: 10),
            _settingTile(Icons.security_rounded, isDe ? '2-Admin Freigabe erforderlich' : 'Require 2-Admin Approval', true),
            const SizedBox(height: 10),
            _settingTile(Icons.cloud_sync_outlined, isDe ? 'Automatischer DATEV Export' : 'Automatic DATEV Export', true),
            const SizedBox(height: 10),
            _settingTile(Icons.lock_outline_rounded, isDe ? 'GoBD Archiv sperren' : 'Lock GoBD Vault', false),
          ],
        ),
      ),
    );
  }

  Widget _settingTile(IconData icon, String title, bool value) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: [
          Icon(icon, color: AppColors.primary, size: 20),
          const SizedBox(width: 14),
          Expanded(
            child: Text(title, style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5, fontWeight: FontWeight.w800)),
          ),
          Switch(
            value: value,
            onChanged: (_) {},
            activeColor: AppColors.primary,
          ),
        ],
      ),
    );
  }
}
