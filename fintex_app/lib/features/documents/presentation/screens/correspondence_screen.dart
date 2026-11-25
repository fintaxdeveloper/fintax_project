import 'package:flutter/material.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../localization.dart';
import '../../../authentication/models/user_model.dart';
import '../widgets/action_needed_card.dart';
import '../widgets/correspondence_letter_card.dart';
import 'letter_detail_screen.dart';
import 'upload_letter_screen.dart';

class CorrespondenceScreen extends StatefulWidget {
  final UserModel user;
  const CorrespondenceScreen({super.key, required this.user});

  @override
  State<CorrespondenceScreen> createState() => _CorrespondenceScreenState();
}

class _CorrespondenceScreenState extends State<CorrespondenceScreen> {
  int _selectedFilterTab = 0; // 0: All, 1: Tax office, 2: Health insurer, etc.
  final _searchCtrl = TextEditingController();

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

        return Scaffold(
      backgroundColor: AppColors.background,
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
              child: Row(
                children: [
                  GestureDetector(
                    onTap: () => Navigator.pop(context),
                    child: Container(
                      width: 42,
                      height: 42,
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(13),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary, size: 20),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      isDe ? 'Schriftverkehr' : 'Correspondence',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 20,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                physics: const BouncingScrollPhysics(),
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: [
                  // Action needed banner
                  ActionNeededCardWidget(
                    count: 2,
                    onTap: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => LetterDetailScreen(
                            user: widget.user,
                            title: 'Query about October contribution statement',
                            subtitle: 'Health insurer',
                            dateOfLetter: '19/11/2026',
                            receivedDate: '21/11/2026',
                            referenceNo: 'BN-2026-10-4471',
                            deadline: '29/11/2026',
                            whatToDo: 'Please reply',
                            statusIndex: 0,
                          ),
                        ),
                      );
                    },
                    isDe: isDe,
                  ),
                  const SizedBox(height: 16),
                  // Upload letter banner card
                  GestureDetector(
                    onTap: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => UploadLetterScreen(user: widget.user)),
                      );
                    },
                    child: Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(22),
                        border: Border.all(color: AppColors.emeraldIcon, width: 1.5),
                        boxShadow: const [
                          BoxShadow(
                            color: Color(0x0C0A4B4E),
                            blurRadius: 14,
                            offset: Offset(0, 4),
                          ),
                        ],
                      ),
                      child: Row(
                        children: [
                          Container(
                            width: 48,
                            height: 48,
                            decoration: BoxDecoration(
                              color: AppColors.emeraldBox,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: const Icon(Icons.camera_alt_rounded, color: AppColors.emeraldIcon, size: 24),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  isDe ? 'Brief hochladen' : 'Upload letter',
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontSize: 16,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  isDe ? 'Foto machen, wir lesen Absender, Frist und Betrag' : 'Take a photo, we read sender, deadline and amount',
                                  style: const TextStyle(
                                    color: AppColors.textSecondary,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const Icon(Icons.chevron_right_rounded, color: AppColors.textSecondary, size: 22),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 24),
                  Text(
                    isDe ? 'Offene Briefe' : 'Open letters',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 16,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 12),
                  CorrespondenceLetterCardWidget(
                    initials: 'KK',
                    title: 'Query about October contribution statement',
                    subtitle: 'Health insurer • 19/11/2026',
                    timeBadge: isDe ? 'Noch 5 Tage' : '5 days left',
                    timeBadgeColor: const Color(0xFFDC2626),
                    statusBadge: 'New',
                    statusBadgeColor: const Color(0xFF334155),
                    onTap: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => LetterDetailScreen(
                            user: widget.user,
                            title: 'Query about October contribution statement',
                            subtitle: 'Health insurer',
                            dateOfLetter: '19/11/2026',
                            receivedDate: '21/11/2026',
                            referenceNo: 'BN-2026-10-4471',
                            deadline: '29/11/2026',
                            whatToDo: 'Please reply',
                            statusIndex: 0,
                          ),
                        ),
                      );
                    },
                    isDe: isDe,
                  ),
                  CorrespondenceLetterCardWidget(
                    initials: 'FA',
                    title: 'Corporate tax assessment 2025',
                    subtitle: 'Tax office • 11/11/2026',
                    toPay: '1,240.00 €',
                    timeBadge: isDe ? 'Noch 17 Tage' : '17 days left',
                    timeBadgeColor: const Color(0xFFD97706),
                    statusBadge: isDe ? 'In Bearbeitung' : 'In progress',
                    statusBadgeColor: const Color(0xFF1E3A8A),
                    onTap: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => LetterDetailScreen(
                            user: widget.user,
                            title: 'Corporate tax assessment 2025',
                            subtitle: 'Tax office',
                            dateOfLetter: '11/11/2026',
                            receivedDate: '14/11/2026',
                            referenceNo: '035 228 61234',
                            deadline: '11/12/2026',
                            whatToDo: 'Please check',
                            statusIndex: 1,
                            replyMessage: 'We checked the assessment and it is correct. Please pay €1,240.00 by the due date.',
                            toPay: '1,240.00 €',
                            dueOn: '14/12/2026',
                          ),
                        ),
                      );
                    },
                    isDe: isDe,
                  ),
                  const SizedBox(height: 20),
                  Text(
                    isDe ? 'Archiv' : 'Archive',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 16,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _searchCtrl,
                    decoration: InputDecoration(
                      hintText: isDe ? 'Suchen: Absender, Aktenzeichen, Betreff' : 'Search: sender, reference, subject',
                      hintStyle: TextStyle(color: AppColors.textSecondary.withValues(alpha: 0.4)),
                      filled: true,
                      fillColor: AppColors.surface,
                      prefixIcon: const Icon(Icons.search_rounded, color: AppColors.textSecondary),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
                      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.border)),
                      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: AppColors.primary)),
                    ),
                  ),
                  const SizedBox(height: 12),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    physics: const BouncingScrollPhysics(),
                    child: Row(
                      children: [
                        _filterChip(0, isDe ? 'Alle' : 'All'),
                        const SizedBox(width: 8),
                        _filterChip(1, isDe ? 'Finanzamt' : 'Tax office'),
                        const SizedBox(width: 8),
                        _filterChip(2, isDe ? 'Krankenkasse' : 'Health insurer'),
                        const SizedBox(width: 8),
                        _filterChip(3, isDe ? 'Berufsgenossenschaft' : 'Employers’ liability insurance'),
                        const SizedBox(width: 8),
                        _filterChip(4, isDe ? 'Stadt / Gemeinde' : 'City / municipality'),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  CorrespondenceLetterCardWidget(
                    initials: 'ST',
                    title: 'Trade tax prepayment',
                    subtitle: 'City / municipality • 14/10/2026',
                    toPay: '380.00 € • Paid',
                    statusBadge: 'Done',
                    statusBadgeColor: AppColors.success,
                    onTap: () {},
                    isDe: isDe,
                  ),
                  CorrespondenceLetterCardWidget(
                    initials: 'BG',
                    title: 'Contribution notice 2025',
                    subtitle: 'Employers’ liability insurance • 09/09/2026',
                    toPay: '612.50 € • Paid',
                    statusBadge: 'Done',
                    statusBadgeColor: AppColors.success,
                    onTap: () {},
                    isDe: isDe,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
      },
    );
  }

  Widget _filterChip(int index, String label) {
    final active = _selectedFilterTab == index;
    return GestureDetector(
      onTap: () => setState(() => _selectedFilterTab = index),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: active ? AppColors.textPrimary : AppColors.surface,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: active ? AppColors.textPrimary : AppColors.border),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: active ? Colors.white : AppColors.textPrimary,
            fontSize: 12.5,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
    );
  }
}
