import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../models/admin_company_detail_model.dart';

class CompanyDetailsListItem extends StatelessWidget {
  final AdminCompanyDetailItem item;
  final bool isSelected;
  final bool isDe;
  final VoidCallback onTap;

  const CompanyDetailsListItem({
    super.key,
    required this.item,
    required this.isSelected,
    required this.isDe,
    required this.onTap,
  });

  Color get _urgencyColor {
    if (item.urgency == 'red') return const Color(0xFFDC2626);
    if (item.urgency == 'amber') return const Color(0xFFD97706);
    return const Color(0xFF64748B);
  }

  String _deadlineText() {
    if (item.diffHours < 0) {
      final h = item.diffHours.abs();
      return isDe ? '$h Std. überfällig' : '${h}h overdue';
    }
    if (item.diffHours <= 72) {
      return isDe ? '${item.diffHours} Std. übrig' : '${item.diffHours} h left';
    }
    final days = (item.diffHours / 24).ceil();
    return isDe ? '$days Tage übrig' : '$days days left';
  }

  String _statusLabel() {
    switch (item.status) {
      case 'in_progress':
        return isDe ? 'In Bearbeitung' : 'In progress';
      case 'query':
        return isDe ? 'Rückfrage' : 'Query';
      case 'done':
        return isDe ? 'Erledigt' : 'Done';
      default:
        return isDe ? 'Neu' : 'New';
    }
  }

  Color _statusColor() {
    switch (item.status) {
      case 'in_progress':
        return const Color(0xFFD97706);
      case 'query':
        return const Color(0xFF7C3AED);
      case 'done':
        return const Color(0xFF10B981);
      default:
        return const Color(0xFF0284C7);
    }
  }

  String _formatShortDate(String raw) {
    try {
      final dt = DateTime.parse(raw).toLocal();
      return '${dt.day.toString().padLeft(2, '0')}/${dt.month.toString().padLeft(2, '0')}, ${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
    } catch (_) {
      return raw;
    }
  }

  @override
  Widget build(BuildContext context) {
    final sColor = _statusColor();
    final uColor = _urgencyColor;

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Container(
          decoration: BoxDecoration(
            color: isSelected ? AppColors.primaryLight.withValues(alpha: 0.45) : AppColors.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(
              color: isSelected ? AppColors.primary : AppColors.border,
              width: isSelected ? 1.5 : 1,
            ),
            boxShadow: const [
              BoxShadow(color: Color(0x060A4B4E), blurRadius: 8, offset: Offset(0, 3)),
            ],
          ),
          child: IntrinsicHeight(
            child: Row(
              children: [
                // Left urgency color bar
                Container(
                  width: 5,
                  decoration: BoxDecoration(
                    color: uColor,
                    borderRadius: const BorderRadius.horizontal(left: Radius.circular(16)),
                  ),
                ),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.all(13),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                '${item.clientName} · ${item.clientNumber}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: AppColors.textSecondary,
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: uColor.withValues(alpha: 0.12),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Text(
                                _deadlineText(),
                                style: TextStyle(
                                  color: uColor,
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 5),
                        Text(
                          item.shortTitle,
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 14,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                '${isDe ? 'Eingang' : 'Received'} ${_formatShortDate(item.receivedAt)} · ${item.assignee}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: AppColors.textTertiary,
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2.5),
                              decoration: BoxDecoration(
                                color: sColor.withValues(alpha: 0.12),
                                borderRadius: BorderRadius.circular(7),
                              ),
                              child: Text(
                                _statusLabel(),
                                style: TextStyle(
                                  color: sColor,
                                  fontSize: 11,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
