import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';

class BankCashQuickNavWidget extends StatelessWidget {
  final VoidCallback onOpenBank;
  final VoidCallback onOpenCash;

  const BankCashQuickNavWidget({
    super.key,
    required this.onOpenBank,
    required this.onOpenCash,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      child: Row(
        children: [
          Expanded(
            child: OutlinedButton.icon(
              onPressed: onOpenBank,
              icon: Icon(Icons.account_balance_rounded, size: 16, color: AppColors.blueIcon),
              label: const Text('Bank'),
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.textPrimary,
                side: const BorderSide(color: AppColors.border),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: OutlinedButton.icon(
              onPressed: onOpenCash,
              icon: Icon(Icons.payments_rounded, size: 16, color: AppColors.emeraldIcon),
              label: const Text('Cash'),
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.textPrimary,
                side: const BorderSide(color: AppColors.border),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
