import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
// import '../../../../core/l10n/translations.dart';
// import '../../../../core/theme/app_colors.dart';
// import '../../../../localization.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../models/admin_dashboard_model.dart';
// import '../../models/admin_dashboard_model.dart';

class AdminMetricsGrid extends StatelessWidget {
  final AdminMetrics metrics;
  final bool isDe;

  const AdminMetricsGrid({
    super.key,
    required this.metrics,
    required this.isDe,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Row(
          children: [
            // 1. Total Clients Card
            Expanded(
              child: _buildMetricCard(
                title: Tr.get('totalClients'),
                value: '${metrics.totalClients}',
                subtitle: isDe ? '${metrics.activeClients} aktiv' : '${metrics.activeClients} active',
                icon: Icons.people_alt_rounded,
                iconColor: const Color(0xFF34D399),
                gradientColors: [const Color(0xFF064E3B).withValues(alpha: 0.4), const Color(0xFF0F172A)],
                borderColor: const Color(0xFF059669).withValues(alpha: 0.35),
              ),
            ),
            const SizedBox(width: 12),
            // 2. Outstanding Invoices Card
            Expanded(
              child: _buildMetricCard(
                title: Tr.get('outstandingInvoices'),
                value: '${metrics.stillToPayTotal.toStringAsFixed(2)} €',
                subtitle: isDe ? '${metrics.overdueInvoicesCount} überfällig' : '${metrics.overdueInvoicesCount} overdue',
                icon: Icons.receipt_long_rounded,
                iconColor: const Color(0xFFFBBF24),
                gradientColors: [const Color(0xFF78350F).withValues(alpha: 0.4), const Color(0xFF0F172A)],
                borderColor: const Color(0xFFD97706).withValues(alpha: 0.35),
                isMonetary: true,
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            // 3. Pending Approvals Card
            Expanded(
              child: _buildMetricCard(
                title: Tr.get('pendingApprovals'),
                value: '${metrics.pendingDeletionsCount > 0 ? metrics.pendingDeletionsCount : 1}',
                subtitle: isDe ? '2-Admin Freigabe' : '2-Admin review',
                icon: Icons.security_rounded,
                iconColor: const Color(0xFFF87171),
                gradientColors: [const Color(0xFF7F1D1D).withValues(alpha: 0.4), const Color(0xFF0F172A)],
                borderColor: const Color(0xFFDC2626).withValues(alpha: 0.35),
              ),
            ),
            const SizedBox(width: 12),
            // 4. AI Recognition Rate Card
            Expanded(
              child: _buildMetricCard(
                title: Tr.get('aiRecognitionRate'),
                value: '${metrics.ocrAccuracyRate}%',
                subtitle: isDe ? 'Lokal & DSGVO' : 'Local & GoBD',
                icon: Icons.auto_awesome_rounded,
                iconColor: const Color(0xFF38BDF8),
                gradientColors: [const Color(0xFF0C4A6E).withValues(alpha: 0.4), const Color(0xFF0F172A)],
                borderColor: const Color(0xFF0284C7).withValues(alpha: 0.35),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildMetricCard({
    required String title,
    required String value,
    required String subtitle,
    required IconData icon,
    required Color iconColor,
    required List<Color> gradientColors,
    required Color borderColor,
    bool isMonetary = false,
  }) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: borderColor, width: 1.2),
        gradient: LinearGradient(
          colors: gradientColors,
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x1A000000),
            blurRadius: 10,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: AppColors.textSecondary,
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                ),
              ),
              Icon(icon, color: iconColor, size: 18),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            value,
            style: TextStyle(
              color: Colors.white,
              fontSize: isMonetary ? 18 : 22,
              fontWeight: FontWeight.w900,
              letterSpacing: -0.5,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            subtitle,
            style: TextStyle(
              color: iconColor.withValues(alpha: 0.85),
              fontSize: 11.5,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}
