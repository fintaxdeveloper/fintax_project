import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';

class ActionNeededCardWidget extends StatelessWidget {
  final int count;
  final VoidCallback onTap;
  final bool isDe;

  const ActionNeededCardWidget({
    super.key,
    required this.count,
    required this.onTap,
    required this.isDe,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: const Color(0xFF7F1D1D),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: const Color(0xFF991B1B)),
        ),
        child: Row(
          children: [
            const Icon(Icons.notifications_active_rounded, color: Colors.white, size: 22),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                isDe ? 'Aktion erforderlich' : 'Action needed',
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 15.5,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
            Container(
              width: 24,
              height: 24,
              decoration: const BoxDecoration(
                color: AppColors.error,
                shape: BoxShape.circle,
              ),
              alignment: Alignment.center,
              child: Text(
                '$count',
                style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w900),
              ),
            ),
            const SizedBox(width: 8),
            const Icon(Icons.chevron_right_rounded, color: Colors.white70, size: 22),
          ],
        ),
      ),
    );
  }
}
