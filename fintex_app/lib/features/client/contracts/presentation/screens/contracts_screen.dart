import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../authentication/models/user_model.dart';
import '../../../documents/presentation/screens/contracts_screen.dart' as legacy;
import '../../logic/controllers/contracts_controller.dart';
import '../widgets/contract_summary_card.dart';
import '../widgets/contracts_quick_actions_widget.dart';
import 'add_contract_screen.dart';

class ContractsScreen extends StatelessWidget {
  final UserModel user;

  const ContractsScreen({super.key, required this.user});

  @override
  Widget build(BuildContext context) {
    final controller = Get.put(
      ContractsController(clientId: user.id),
      tag: 'contracts_${user.id}',
    );

    return Material(
      color: AppColors.background,
      child: Column(
        children: [
          Obx(
            () => SafeArea(
              bottom: false,
              child: Column(
                children: [
                  ContractSummaryCard(
                    model: controller.data.value,
                    isLoading: controller.isLoading.value,
                    onRefresh: controller.loadContracts,
                  ),
                  ContractsQuickActionsWidget(
                    onAddContract: () async {
                      await Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => AddContractScreen(user: user)),
                      );
                      controller.loadContracts();
                    },
                  ),
                ],
              ),
            ),
          ),
          Expanded(
            child: legacy.ContractsScreen(user: user),
          ),
        ],
      ),
    );
  }
}
