import 'package:flutter/material.dart';
import '../../../../../../core/theme/app_colors.dart';

class CashAmountSummaryWidget extends StatelessWidget {
  final bool isDe;
  final double openingBalance;
  final double totalIncome;
  final double totalExpense;
  final double closingBalance;
  final VoidCallback onEditOpeningBalance;

  const CashAmountSummaryWidget({
    super.key,
    required this.isDe,
    required this.openingBalance,
    required this.totalIncome,
    required this.totalExpense,
    required this.closingBalance,
    required this.onEditOpeningBalance,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceAround,
        children: [
          GestureDetector(
            onTap: onEditOpeningBalance,
            child: _item(
              label: isDe ? 'Anfang ✎' : 'Opening ✎',
              value: '${openingBalance.toStringAsFixed(2)} €',
              color: AppColors.textPrimary,
            ),
          ),
          Container(width: 1, height: 20, color: AppColors.border),
          _item(
            label: isDe ? 'Einnahmen' : 'Income',
            value: '+${totalIncome.toStringAsFixed(2)} €',
            color: const Color(0xFF10B981),
          ),
          Container(width: 1, height: 20, color: AppColors.border),
          _item(
            label: isDe ? 'Ausgaben' : 'Expense',
            value: '-${totalExpense.toStringAsFixed(2)} €',
            color: const Color(0xFFEF4444),
          ),
          Container(width: 1, height: 20, color: AppColors.border),
          _item(
            label: isDe ? 'Bestand' : 'Balance',
            value: '${closingBalance.toStringAsFixed(2)} €',
            color: AppColors.primary,
          ),
        ],
      ),
    );
  }

  Widget _item({
    required String label,
    required String value,
    required Color color,
  }) {
    return Column(
      children: [
        Text(
          label,
          style: const TextStyle(color: AppColors.textSecondary, fontSize: 11, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 3),
        Text(
          value,
          style: TextStyle(color: color, fontSize: 13, fontWeight: FontWeight.w900),
        ),
      ],
    );
  }
}
