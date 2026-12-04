import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../models/financial_accounting_model.dart';

class FinancialAccountingSummaryCard extends StatelessWidget {
  final FinancialAccountingModel model;
  final bool isLoading;
  final VoidCallback onRefresh;

  const FinancialAccountingSummaryCard({
    super.key,
    required this.model,
    required this.isLoading,
    required this.onRefresh,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 12, 16, 4),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: [
          _stat('Bank', '${model.bankAccountsCount}', AppColors.blueIcon),
          _divider(),
          _stat('Cash', '${model.cashEntriesCount}', AppColors.emeraldIcon),
          _divider(),
          _stat('Docs', '${model.documentsCount}', AppColors.primary),
          IconButton(
            onPressed: isLoading ? null : onRefresh,
            icon: isLoading
                ? const SizedBox(
                    width: 16,
                    height: 16,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.refresh_rounded, size: 18, color: AppColors.textSecondary),
          ),
        ],
      ),
    );
  }

  Widget _stat(String label, String value, Color color) {
    return Expanded(
      child: Column(
        children: [
          Text(value, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: color)),
          const SizedBox(height: 2),
          Text(label, style: const TextStyle(fontSize: 11, color: AppColors.textSecondary)),
        ],
      ),
    );
  }

  Widget _divider() => Container(width: 1, height: 24, color: AppColors.borderLight);
}
