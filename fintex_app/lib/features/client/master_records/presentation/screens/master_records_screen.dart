import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../authentication/models/user_model.dart';
import '../../../documents/presentation/screens/master_records_screen.dart' as legacy;
import '../../logic/controllers/master_records_controller.dart';
import '../widgets/master_records_quick_nav_widget.dart';
import '../widgets/master_records_status_card.dart';
import 'company_details_view_screen.dart';

class MasterRecordsScreen extends StatelessWidget {
  final UserModel user;

  const MasterRecordsScreen({super.key, required this.user});

  @override
  Widget build(BuildContext context) {
    final controller = Get.put(
      MasterRecordsController(clientId: user.id),
      tag: 'master_${user.id}',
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
                  MasterRecordsStatusCard(
                    model: controller.data.value,
                    isLoading: controller.isLoading.value,
                    onRefresh: controller.loadMasterRecords,
                  ),
                  MasterRecordsQuickNavWidget(
                    onViewCompanyDetails: () => Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => CompanyDetailsViewScreen(user: user)),
                    ),
                  ),
                ],
              ),
            ),
          ),
          Expanded(
            child: legacy.MasterRecordsScreen(user: user),
          ),
        ],
      ),
    );
  }
}
