import 'package:flutter/material.dart';
import '../l10n/translations.dart';
import '../theme/app_colors.dart';

class StatusBadge extends StatelessWidget {
  final String label;
  final Color color;
  final Color? backgroundColor;
  final IconData? icon;

  const StatusBadge({
    super.key,
    required this.label,
    required this.color,
    this.backgroundColor,
    this.icon,
  });

  factory StatusBadge.processing() => StatusBadge(
        label: Tr.get('statusProcessing'),
        color: AppColors.primary,
        backgroundColor: AppColors.primaryLight,
        icon: Icons.hourglass_top_rounded,
      );

  factory StatusBadge.approved() => StatusBadge(
        label: Tr.get('statusApproved'),
        color: AppColors.success,
        backgroundColor: AppColors.successLight,
        icon: Icons.check_circle_rounded,
      );

  factory StatusBadge.needsAttention() => StatusBadge(
        label: Tr.get('statusNeedsAttention'),
        color: AppColors.warning,
        backgroundColor: AppColors.warningLight,
        icon: Icons.warning_rounded,
      );

  factory StatusBadge.exported() => StatusBadge(
        label: Tr.get('statusExported'),
        color: AppColors.success,
        backgroundColor: AppColors.successLight,
        icon: Icons.cloud_done_rounded,
      );

  factory StatusBadge.active() => StatusBadge(
        label: Tr.get('statusActive'),
        color: AppColors.success,
        backgroundColor: AppColors.successLight,
      );

  factory StatusBadge.inactive() => StatusBadge(
        label: Tr.get('statusInactive'),
        color: AppColors.textTertiary,
        backgroundColor: AppColors.borderLight,
      );

  factory StatusBadge.fromStatus(String status) {
    switch (status.toUpperCase()) {
      case 'APPROVED':
        return StatusBadge.approved();
      case 'NEEDS_ATTENTION':
        return StatusBadge.needsAttention();
      case 'EXPORTED':
        return StatusBadge.exported();
      default:
        return StatusBadge.processing();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: backgroundColor ?? color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 12, color: color),
            const SizedBox(width: 4),
          ],
          Text(
            label,
            style: TextStyle(
              color: color,
              fontSize: 11,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}
