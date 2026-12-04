import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../authentication/models/user_model.dart';
import '../../../documents/presentation/screens/financial_accounting_screen.dart' as legacy;
import '../../bank/presentation/screens/bank_screen.dart';
import '../../cash/presentation/screens/cash_screen.dart';
import '../../logic/controllers/financial_accounting_controller.dart';
import '../widgets/bank_cash_quick_nav_widget.dart';
import '../widgets/financial_accounting_summary_card.dart';

class FinancialAccountingScreen extends StatelessWidget {
  final UserModel user;

  const FinancialAccountingScreen({super.key, required this.user});

  @override
  Widget build(BuildContext context) {
    final controller = Get.put(
      FinancialAccountingController(clientId: user.id),
      tag: 'fin_acc_${user.id}',
    );
    final now = DateTime.now();

    return Material(
      color: AppColors.background,
      child: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: MediaQuery.removePadding(
                context: context,
                removeTop: true,
                child: legacy.FinancialAccountingScreen(user: user),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
