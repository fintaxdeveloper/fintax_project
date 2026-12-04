import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../authentication/models/user_model.dart';
import '../../../documents/presentation/screens/invoices_from_fintax_screen.dart' as legacy;
import '../../logic/controllers/invoices_from_fintax_controller.dart';
import '../widgets/fintax_invoice_summary_card.dart';

class InvoicesFromFinTaxScreen extends StatelessWidget {
  final UserModel user;

  const InvoicesFromFinTaxScreen({super.key, required this.user});

  @override
  Widget build(BuildContext context) {
    final controller = Get.put(
      InvoicesFromFintaxController(clientId: user.id),
      tag: 'fintax_inv_${user.id}',
    );

    return Material(
      color: AppColors.background,
      child: Column(
        children: [
          Obx(
            () => SafeArea(
              bottom: false,
              child: FintaxInvoiceSummaryCard(
                model: controller.data.value,
                isLoading: controller.isLoading.value,
                onRefresh: controller.loadInvoices,
              ),
            ),
          ),
          Expanded(
            child: legacy.InvoicesFromFinTaxScreen(user: user),
          ),
        ],
      ),
    );
  }
}
