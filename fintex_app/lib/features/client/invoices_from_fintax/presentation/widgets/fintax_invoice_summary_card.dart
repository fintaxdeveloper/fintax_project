import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../models/invoices_from_fintax_model.dart';

class FintaxInvoiceSummaryCard extends StatelessWidget {
  final InvoicesFromFintaxModel model;
  final bool isLoading;
  final VoidCallback onRefresh;

  const FintaxInvoiceSummaryCard({
    super.key,
    required this.model,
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
          Icon(Icons.receipt_long_rounded, color: AppColors.blueIcon, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              'Open: ${model.openCount} (€${model.openAmount.toStringAsFixed(2)}) · Total: ${model.totalCount}',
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
