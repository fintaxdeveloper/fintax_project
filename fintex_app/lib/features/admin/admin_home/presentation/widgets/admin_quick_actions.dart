import 'package:flutter/material.dart';

import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
// import '../../../../core/l10n/translations.dart';
// import '../../../../core/theme/app_colors.dart';
// import '../../../../localization.dart';

class AdminQuickActions extends StatelessWidget {
  final bool isDe;
  final VoidCallback onNewClient;
  final VoidCallback onAssignStaff;
  final VoidCallback onDatevReview;
  final VoidCallback onSystemBackup;
  final VoidCallback onSwitchToClientView;

  const AdminQuickActions({
    super.key,
    required this.isDe,
    required this.onNewClient,
    required this.onAssignStaff,
    required this.onDatevReview,
    required this.onSystemBackup,
    required this.onSwitchToClientView,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          Tr.get('quickManagement'),
          style: const TextStyle(
            color: AppColors.textPrimary,
            fontSize: 15,
            fontWeight: FontWeight.w800,
          ),
        ),
        const SizedBox(height: 12),

        // 4 Action pills
        Row(
          children: [
            _buildActionItem(
              title: Tr.get('addNewClient'),
              icon: Icons.person_add_rounded,
              color: const Color(0xFF10B981),
              onTap: onNewClient,
            ),
            const SizedBox(width: 10),
            _buildActionItem(
              title: Tr.get('assignStaff'),
              icon: Icons.badge_rounded,
              color: const Color(0xFF38BDF8),
              onTap: onAssignStaff,
            ),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            _buildActionItem(
              title: Tr.get('datevReviewGate'),
              icon: Icons.verified_user_rounded,
              color: const Color(0xFFF59E0B),
              onTap: onDatevReview,
            ),
            const SizedBox(width: 10),
            _buildActionItem(
              title: Tr.get('systemHealth'),
              icon: Icons.dns_rounded,
              color: const Color(0xFFA855F7),
              onTap: onSystemBackup,
            ),
          ],
        ),
        const SizedBox(height: 12),

        // Switch to Client View Button (High Priority User request)
        GestureDetector(
          onTap: onSwitchToClientView,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
            decoration: BoxDecoration(
              gradient: const LinearGradient(
                colors: [Color(0xFF0F172A), Color(0xFF1E293B)],
                begin: Alignment.centerLeft,
                end: Alignment.centerRight,
              ),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFF38BDF8).withValues(alpha: 0.5)),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Icon(Icons.swap_horiz_rounded, color: Color(0xFF38BDF8), size: 20),
                const SizedBox(width: 10),
                Text(
                  Tr.get('switchToClientView'),
                  style: const TextStyle(
                    color: Color(0xFF38BDF8),
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildActionItem({
    required String title,
    required IconData icon,
    required Color color,
    required VoidCallback onTap,
  }) {
    return Expanded(
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppColors.border),
          ),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(7),
                decoration: BoxDecoration(
                  color: color.withValues(alpha: 0.15),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(icon, color: color, size: 18),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
