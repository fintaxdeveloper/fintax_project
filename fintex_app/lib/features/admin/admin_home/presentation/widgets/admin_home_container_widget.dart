import 'package:flutter/material.dart';

import '../../../../../core/theme/app_colors.dart';
// import '../../../../core/theme/app_colors.dart';

class AdminHomeContainerWidget extends StatelessWidget {
  final String count;
  final dynamic label; // Can be String or Text widget
  final Color? countColor;
  final Color? accentColor;
  final IconData? icon;
  final String? subtitle;
  final VoidCallback? onTap;

  const AdminHomeContainerWidget({
    super.key,
    required this.count,
    required this.label,
    this.countColor,
    this.accentColor,
    this.icon,
    this.subtitle,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final resolvedAccent = accentColor ?? countColor ?? AppColors.primary;

    final Widget labelWidget = label is Widget
        ? label
        : Text(
            label.toString(),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: AppColors.textSecondary,
              fontSize: 12,
              fontWeight: FontWeight.w600,
              letterSpacing: -0.2,
            ),
          );

    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: resolvedAccent.withValues(alpha: 0.18),
          width: 1.3,
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0A0A4B4E),
            blurRadius: 16,
            offset: Offset(0, 6),
          ),
        ],
      ),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(20),
          splashColor: resolvedAccent.withValues(alpha: 0.12),
          highlightColor: resolvedAccent.withValues(alpha: 0.06),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: SingleChildScrollView(
              physics: const NeverScrollableScrollPhysics(),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  // Top Row: Icon on left, Numeric Value right-aligned
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    crossAxisAlignment: CrossAxisAlignment.center,
                    children: [
                      if (icon != null)
                        Container(
                          width: 34,
                          height: 34,
                          decoration: BoxDecoration(
                            gradient: LinearGradient(
                              begin: Alignment.topLeft,
                              end: Alignment.bottomRight,
                              colors: [
                                resolvedAccent.withValues(alpha: 0.18),
                                resolvedAccent.withValues(alpha: 0.08),
                              ],
                            ),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(
                              color: resolvedAccent.withValues(alpha: 0.25),
                              width: 1,
                            ),
                            boxShadow: [
                              BoxShadow(
                                color: resolvedAccent.withValues(alpha: 0.12),
                                blurRadius: 4,
                                offset: const Offset(0, 2),
                              ),
                            ],
                          ),
                          alignment: Alignment.center,
                          child: Icon(icon, color: resolvedAccent, size: 16),
                        )
                      else
                        const SizedBox(width: 34, height: 34),

                      // Right-aligned Numeric Value
                      Expanded(
                        child: Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            alignment: Alignment.centerRight,
                            child: Text(
                              count,
                              style: TextStyle(
                                color: countColor ?? AppColors.textPrimary,
                                fontSize: 26,
                                fontWeight: FontWeight.w900,
                                letterSpacing: -0.8,
                                height: 1.1,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),

                  const SizedBox(height: 8),

                  // Middle: Label
                  labelWidget,

                  // Bottom: Subtitle Micro-badge / Pill
                  if (subtitle != null && subtitle!.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                      decoration: BoxDecoration(
                        color: resolvedAccent.withValues(alpha: 0.09),
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(
                          color: resolvedAccent.withValues(alpha: 0.2),
                          width: 0.8,
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 4,
                            height: 4,
                            decoration: BoxDecoration(
                              color: resolvedAccent,
                              shape: BoxShape.circle,
                            ),
                          ),
                          const SizedBox(width: 4),
                          Flexible(
                            child: Text(
                              subtitle!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: resolvedAccent,
                                fontSize: 10,
                                fontWeight: FontWeight.w700,
                                letterSpacing: 0.1,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
