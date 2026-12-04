import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';

class CorrespondenceQuickActionsWidget extends StatelessWidget {
  final VoidCallback onUploadLetter;

  const CorrespondenceQuickActionsWidget({
    super.key,
    required this.onUploadLetter,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      child: SizedBox(
        width: double.infinity,
        child: OutlinedButton.icon(
          onPressed: onUploadLetter,
          icon: Icon(Icons.upload_file_rounded, size: 16, color: AppColors.orangeIcon),
          label: const Text('Upload Letter'),
          style: OutlinedButton.styleFrom(
            foregroundColor: AppColors.textPrimary,
            side: const BorderSide(color: AppColors.border),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
          ),
        ),
      ),
    );
  }
}
