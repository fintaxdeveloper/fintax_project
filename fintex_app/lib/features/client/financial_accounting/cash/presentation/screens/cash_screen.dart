import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../../../../../core/theme/app_colors.dart';
import '../../../../authentication/models/user_model.dart';
import '../../../../documents/presentation/screens/cash_screen.dart' as legacy;
import '../../logic/controllers/cash_controller.dart';
import '../widgets/cash_summary_card.dart';

class CashScreen extends StatelessWidget {
  final UserModel user;
  final int month; // 0-11
  final int year;

  const CashScreen({
    super.key,
    required this.user,
    required this.month,
    required this.year,
  });

  @override
  Widget build(BuildContext context) {
    final controller = Get.put(
      CashController(clientId: user.id, month: month + 1, year: year),
      tag: 'cash_${user.id}_${year}_$month',
    );

    return Material(
      color: AppColors.background,
      child: Column(
        children: [
          Obx(
            () => SafeArea(
              bottom: false,
              child: CashSummaryCard(
                model: controller.data.value,
                isLoading: controller.isLoading.value,
                onRefresh: controller.loadCashOverview,
              ),
            ),
          ),
          Expanded(
            child: legacy.CashScreen(user: user, month: month, year: year),
          ),
        ],
      ),
    );
  }
}
