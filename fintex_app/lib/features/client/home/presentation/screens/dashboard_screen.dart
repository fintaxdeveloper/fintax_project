import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../authentication/models/user_model.dart';
import '../widgets/home_app_bar.dart';
import '../widgets/home_card.dart';
import '../widgets/home_folder_grid.dart';

class DashboardScreen extends StatelessWidget {
  final UserModel user;
  const DashboardScreen({super.key, required this.user});

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, _, _) {
        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  HomeAppBar(user: user, greeting: Tr.get('overview')),
                  const SizedBox(height: 24),
                  const Text(
                    'Dashboard Key Metrics',
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.bold,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 16),
                  HomeFolderGrid(
                    tileHeight: 110,
                    children: [
                      HomeFolderCard(
                        icon: Icons.receipt_long_rounded,
                        iconBoxColor: AppColors.greenBox,
                        iconColor: AppColors.greenIcon,
                        title: Tr.get('accounting'),
                        badgeText: '12',
                        onTap: () {},
                      ),
                      HomeFolderCard(
                        icon: Icons.people_alt_rounded,
                        iconBoxColor: AppColors.yellowBox,
                        iconColor: AppColors.yellowIcon,
                        title: Tr.get('payroll'),
                        badgeText: '5',
                        onTap: () {},
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
