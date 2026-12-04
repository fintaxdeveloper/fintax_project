import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';

class ContractsQuickActionsWidget extends StatelessWidget {
  final VoidCallback onAddContract;

  const ContractsQuickActionsWidget({
    super.key,
    required this.onAddContract,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      child: SizedBox(
        width: double.infinity,
        child: OutlinedButton.icon(
          onPressed: onAddContract,
          icon: Icon(Icons.add_circle_outline_rounded, size: 16, color: AppColors.emeraldIcon),
          label: const Text('Add Contract'),
          style: OutlinedButton.styleFrom(
            foregroundColor: AppColors.textPrimary,
            side: const BorderSide(color: AppColors.border),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
          ),
        ),
      ),
    );
  }
}
