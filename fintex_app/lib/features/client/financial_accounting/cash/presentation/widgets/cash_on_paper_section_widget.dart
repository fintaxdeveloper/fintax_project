import 'package:flutter/material.dart';
import '../../../../../../core/theme/app_colors.dart';

class CashOnPaperSectionWidget extends StatelessWidget {
  final bool isDe;
  final String monthLabel;
  final int paperPagesCount;
  final int cashReceiptsCount;
  final int zReportsCount;
  final VoidCallback onPhotographPage;
  final VoidCallback onAddEntries;
  final VoidCallback onSwitchToInApp;
  final VoidCallback onOpenCashReceipts;
  final VoidCallback onUploadZReport;

  const CashOnPaperSectionWidget({
    super.key,
    required this.isDe,
    required this.monthLabel,
    required this.paperPagesCount,
    required this.cashReceiptsCount,
    required this.zReportsCount,
    required this.onPhotographPage,
    required this.onAddEntries,
    required this.onSwitchToInApp,
    required this.onOpenCashReceipts,
    required this.onUploadZReport,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.borderLight, width: 1.5),
            boxShadow: [
              BoxShadow(
                color: AppColors.primary.withValues(alpha: 0.04),
                blurRadius: 10,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                isDe ? 'Kassenbuchseiten fotografieren' : 'Photograph cash book pages',
                style: const TextStyle(color: AppColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w900),
              ),
              const SizedBox(height: 4),
              Text(
                isDe
                    ? 'Jede beschriebene Seite des Monats. Bitte das Papierbuch aufbewahren.'
                    : 'Every written page of the month. Please keep the paper book.',
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5, fontWeight: FontWeight.w500),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: SizedBox(
                      height: 46,
                      child: ElevatedButton.icon(
                        onPressed: onPhotographPage,
                        icon: const Icon(Icons.camera_alt_outlined, size: 18),
                        label: Text(
                          isDe ? 'Seite fotografieren' : 'Photograph page',
                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primary,
                          foregroundColor: Colors.white,
                          elevation: 0,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: SizedBox(
                      height: 46,
                      child: ElevatedButton.icon(
                        onPressed: onAddEntries,
                        icon: const Icon(Icons.edit_note_rounded, size: 18),
                        label: Text(
                          isDe ? 'Einträge hinzufügen' : 'Add entries',
                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primaryLight,
                          foregroundColor: AppColors.primary,
                          elevation: 0,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    isDe ? '$paperPagesCount Seiten hochgeladen' : '$paperPagesCount pages uploaded',
                    style: const TextStyle(color: AppColors.textPrimary, fontSize: 13, fontWeight: FontWeight.w700),
                  ),
                  OutlinedButton(
                    onPressed: onSwitchToInApp,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.primary,
                      side: const BorderSide(color: AppColors.borderLight),
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    child: Text(
                      isDe ? 'Stattdessen tippen' : 'Type it instead',
                      style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Container(
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: AppColors.borderLight, width: 1.5),
            boxShadow: [
              BoxShadow(
                color: AppColors.primary.withValues(alpha: 0.04),
                blurRadius: 10,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: Column(
            children: [
              _docTile(
                icon: Icons.edit_note_rounded,
                title: isDe ? 'Einträge aus Papier-Kassenbuch hinzufügen' : 'Add entries from paper cash book',
                subtitle: isDe ? 'Beträge & Einnahmen/Ausgaben manuell erfassen' : 'Manual entry of amounts & receipts',
                onTap: onAddEntries,
              ),
              const Divider(height: 1, color: AppColors.borderLight),
              _docTile(
                icon: Icons.receipt_long_rounded,
                title: isDe ? 'Kassenbelege' : 'Cash receipts',
                subtitle: isDe ? 'Belege für Barzahlungen' : 'Receipts for cash payments',
                count: cashReceiptsCount,
                onTap: onOpenCashReceipts,
              ),
              const Divider(height: 1, color: AppColors.borderLight),
              _docTile(
                icon: Icons.description_outlined,
                title: isDe ? 'Z-Bon hochladen' : 'Upload Z report',
                subtitle: isDe ? 'Wenn Sie auch eine Registrierkasse nutzen' : 'If you also use a cash register',
                count: zReportsCount > 0 ? zReportsCount : null,
                onTap: onUploadZReport,
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _docTile({
    required IconData icon,
    required String title,
    required String subtitle,
    int? count,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(18),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(color: AppColors.primaryLight, borderRadius: BorderRadius.circular(12)),
              child: Icon(icon, color: AppColors.primary, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: const TextStyle(color: AppColors.textPrimary, fontSize: 14.5, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 2),
                  Text(subtitle, style: const TextStyle(color: AppColors.textSecondary, fontSize: 12, fontWeight: FontWeight.w500)),
                ],
              ),
            ),
            if (count != null) ...[
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: AppColors.borderLight),
                ),
                child: Text('$count', style: const TextStyle(color: AppColors.textPrimary, fontSize: 12, fontWeight: FontWeight.w800)),
              ),
              const SizedBox(width: 6),
            ],
            const Icon(Icons.chevron_right_rounded, color: AppColors.textTertiary, size: 20),
          ],
        ),
      ),
    );
  }
}
