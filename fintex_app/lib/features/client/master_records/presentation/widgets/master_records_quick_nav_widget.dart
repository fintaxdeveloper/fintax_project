import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';

class MasterRecordsQuickNavWidget extends StatelessWidget {
  final VoidCallback onViewCompanyDetails;

  const MasterRecordsQuickNavWidget({
    super.key,
    required this.onViewCompanyDetails,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      child: SizedBox(
        width: double.infinity,
        child: OutlinedButton.icon(
          onPressed: onViewCompanyDetails,
          icon: Icon(Icons.business_rounded, size: 16, color: AppColors.indigoIcon),
          label: const Text('View Company Details'),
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
