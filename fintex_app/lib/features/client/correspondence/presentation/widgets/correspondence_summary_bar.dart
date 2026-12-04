import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';

class CorrespondenceSummaryBar extends StatelessWidget {
  final int totalCount;
  final int openCount;
  final bool isLoading;
  final VoidCallback onRefresh;

  const CorrespondenceSummaryBar({
    super.key,
    required this.totalCount,
    required this.openCount,
    required this.isLoading,
    required this.onRefresh,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 10, 16, 4),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: [
          Icon(Icons.mail_outline_rounded, color: AppColors.orangeIcon, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              'Letters: $totalCount  ·  Open: $openCount',
              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.textPrimary),
            ),
          ),
          IconButton(
            onPressed: isLoading ? null : onRefresh,
            icon: isLoading
                ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.refresh_rounded, size: 18, color: AppColors.textSecondary),
          ),
        ],
      ),
    );
  }
}
