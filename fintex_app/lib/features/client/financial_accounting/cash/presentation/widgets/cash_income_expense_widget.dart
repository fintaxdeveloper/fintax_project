import 'package:flutter/material.dart';
import '../../../../../../core/theme/app_colors.dart';

class CashIncomeExpenseWidget extends StatelessWidget {
  final bool isDe;
  final int allCount;
  final int incomeCount;
  final int expenseCount;
  final String selectedFilter;
  final VoidCallback onAddIncome;
  final VoidCallback onAddExpense;
  final ValueChanged<String> onFilterChanged;

  const CashIncomeExpenseWidget({
    super.key,
    required this.isDe,
    required this.allCount,
    required this.incomeCount,
    required this.expenseCount,
    required this.selectedFilter,
    required this.onAddIncome,
    required this.onAddExpense,
    required this.onFilterChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: ElevatedButton.icon(
                onPressed: onAddIncome,
                icon: const Icon(Icons.add_circle_outline_rounded, size: 18),
                label: Text(isDe ? '+ Einnahme' : '+ Income'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF10B981),
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: ElevatedButton.icon(
                onPressed: onAddExpense,
                icon: const Icon(Icons.remove_circle_outline_rounded, size: 18),
                label: Text(isDe ? '- Ausgabe' : '- Expense'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFFEF4444),
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            _filterChip(isDe ? 'Alle ($allCount)' : 'All ($allCount)', 'all'),
            const SizedBox(width: 6),
            _filterChip(isDe ? 'Einnahmen ($incomeCount)' : 'Income ($incomeCount)', 'income'),
            const SizedBox(width: 6),
            _filterChip(isDe ? 'Ausgaben ($expenseCount)' : 'Expense ($expenseCount)', 'expense'),
          ],
        ),
      ],
    );
  }

  Widget _filterChip(String label, String value) {
    final active = selectedFilter == value;
    return GestureDetector(
      onTap: () => onFilterChanged(value),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: active ? AppColors.primary : AppColors.surface,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: active ? AppColors.primary : AppColors.border),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: active ? Colors.white : AppColors.textSecondary,
            fontSize: 11.5,
            fontWeight: active ? FontWeight.w800 : FontWeight.w600,
          ),
        ),
      ),
    );
  }
}
