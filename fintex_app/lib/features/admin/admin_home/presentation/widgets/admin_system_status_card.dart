import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
// import '../../../../core/l10n/translations.dart';
// import '../../../../core/theme/app_colors.dart';
// import '../../../../localization.dart';
import '../../../models/admin_dashboard_model.dart';
// import '../../models/admin_dashboard_model.dart';

class AdminSystemStatusCard extends StatelessWidget {
  final AdminSystemHealth health;
  final bool isDe;

  const AdminSystemStatusCard({
    super.key,
    required this.health,
    required this.isDe,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 8,
                height: 8,
                decoration: const BoxDecoration(
                  color: Color(0xFF10B981),
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 8),
              Text(
                Tr.get('infrastructureStatus'),
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 14.5,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),

          _buildStatusRow(
            label: Tr.get('databaseLabel'),
            value: health.databaseName,
            statusBadge: health.database,
            isSuccess: health.database == 'ONLINE',
          ),
          const Divider(height: 18, color: AppColors.borderLight),
          _buildStatusRow(
            label: Tr.get('gobdVaultLabel'),
            value: isDe ? 'Verschlüsselt & GoBD-konform' : 'Encrypted & GoBD Certified',
            statusBadge: 'VERIFIED',
            isSuccess: true,
          ),
          const Divider(height: 18, color: AppColors.borderLight),
          _buildStatusRow(
            label: Tr.get('aiEngineLabel'),
            value: health.aiEngine,
            statusBadge: 'READY',
            isSuccess: true,
          ),
          const Divider(height: 18, color: AppColors.borderLight),
          _buildStatusRow(
            label: Tr.get('serverLocationLabel'),
            value: health.serverLocation,
            statusBadge: 'EU-WEST',
            isSuccess: true,
          ),
        ],
      ),
    );
  }

  Widget _buildStatusRow({
    required String label,
    required String value,
    required String statusBadge,
    required bool isSuccess,
  }) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 11.5, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 2),
            Text(
              value,
              style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w700),
            ),
          ],
        ),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
          decoration: BoxDecoration(
            color: isSuccess
                ? const Color(0xFF10B981).withValues(alpha: 0.15)
                : const Color(0xFFEF4444).withValues(alpha: 0.15),
            borderRadius: BorderRadius.circular(6),
          ),
          child: Text(
            statusBadge,
            style: TextStyle(
              color: isSuccess ? const Color(0xFF34D399) : const Color(0xFFF87171),
              fontSize: 10,
              fontWeight: FontWeight.w900,
            ),
          ),
        ),
      ],
    );
  }
}
