import 'package:flutter/material.dart';
import '../../../../../../core/theme/app_colors.dart';
import '../../../../documents/presentation/screens/cash_screen.dart' show CashRecordMode;

class CashModeSelectorWidget extends StatelessWidget {
  final bool isDe;
  final CashRecordMode selectedMode;
  final ValueChanged<CashRecordMode> onModeChanged;

  const CashModeSelectorWidget({
    super.key,
    required this.isDe,
    required this.selectedMode,
    required this.onModeChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.borderLight, width: 1.5),
        boxShadow: [
          BoxShadow(
            color: AppColors.primary.withValues(alpha: 0.04),
            blurRadius: 10,
            offset: const Offset(0, 3),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            isDe ? 'Wie führen Sie Ihre Kassenaufzeichnungen?' : 'How do you keep your cash records?',
            style: const TextStyle(
              color: AppColors.textPrimary,
              fontSize: 15.5,
              fontWeight: FontWeight.w900,
              letterSpacing: -0.2,
            ),
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(3.5),
            decoration: BoxDecoration(
              color: AppColors.background,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppColors.borderLight),
            ),
            child: Row(
              children: [
                _modeTab(
                  label: isDe ? 'In der App' : 'In the app',
                  selected: selectedMode == CashRecordMode.inApp,
                  onTap: () => onModeChanged(CashRecordMode.inApp),
                ),
                _modeTab(
                  label: isDe ? 'Auf Papier' : 'On paper',
                  selected: selectedMode == CashRecordMode.onPaper,
                  onTap: () => onModeChanged(CashRecordMode.onPaper),
                ),
                _modeTab(
                  label: isDe ? 'Registrierkasse' : 'Cash register',
                  selected: selectedMode == CashRecordMode.cashRegister,
                  onTap: () => onModeChanged(CashRecordMode.cashRegister),
                ),
              ],
            ),
          ),
          const SizedBox(height: 8),
        ],
      ),
    );
  }

  Widget _modeTab({
    required String label,
    required bool selected,
    required VoidCallback onTap,
  }) {
    return Expanded(
      child: GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 200),
          alignment: Alignment.center,
          padding: const EdgeInsets.symmetric(vertical: 8),
          decoration: BoxDecoration(
            color: selected ? AppColors.primary : Colors.transparent,
            borderRadius: BorderRadius.circular(11),
            boxShadow: selected
                ? [
                    BoxShadow(
                      color: AppColors.primary.withValues(alpha: 0.25),
                      blurRadius: 6,
                      offset: const Offset(0, 2),
                    ),
                  ]
                : null,
          ),
          child: Text(
            label,
            textAlign: TextAlign.center,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: selected ? Colors.white : AppColors.textSecondary,
              fontSize: 12,
              fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
            ),
          ),
        ),
      ),
    );
  }
}
