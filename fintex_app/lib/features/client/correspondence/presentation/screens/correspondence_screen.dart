import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../authentication/models/user_model.dart';
import '../../../documents/presentation/screens/correspondence_screen.dart' as legacy;
import '../../logic/controllers/correspondence_controller.dart';
import '../widgets/correspondence_quick_actions_widget.dart';
import '../widgets/correspondence_summary_bar.dart';
import 'upload_letter_screen.dart';

class CorrespondenceScreen extends StatelessWidget {
  final UserModel user;

  const CorrespondenceScreen({super.key, required this.user});

  @override
  Widget build(BuildContext context) {
    final controller = Get.put(
      CorrespondenceController(clientId: user.id),
      tag: 'corr_${user.id}',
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
                  CorrespondenceSummaryBar(
                    totalCount: controller.letters.length,
                    openCount: controller.letters.where((l) => l.status.toUpperCase() != 'DONE').length,
                    isLoading: controller.isLoading.value,
                    onRefresh: controller.loadLetters,
                  ),
                  CorrespondenceQuickActionsWidget(
                    onUploadLetter: () async {
                      await Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => UploadLetterScreen(user: user)),
                      );
                      controller.loadLetters();
                    },
                  ),
                ],
              ),
            ),
          ),
          Expanded(
            child: legacy.CorrespondenceScreen(user: user),
          ),
        ],
      ),
    );
  }
}
