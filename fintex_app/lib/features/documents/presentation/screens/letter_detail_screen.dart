import 'package:flutter/material.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_snackbar.dart';
import '../../../../localization.dart';
import '../../../authentication/models/user_model.dart';

class LetterDetailScreen extends StatelessWidget {
  final UserModel user;
  final String title;
  final String subtitle;
  final String dateOfLetter;
  final String receivedDate;
  final String referenceNo;
  final String deadline;
  final String whatToDo;
  final int statusIndex; // 0: New, 1: In progress, 2: Done
  final String? replyMessage;
  final String? toPay;
  final String? dueOn;

  const LetterDetailScreen({
    super.key,
    required this.user,
    required this.title,
    required this.subtitle,
    required this.dateOfLetter,
    required this.receivedDate,
    required this.referenceNo,
    required this.deadline,
    required this.whatToDo,
    required this.statusIndex,
    this.replyMessage,
    this.toPay,
    this.dueOn,
  });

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
                  Text(
                    subtitle,
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    title,
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 22,
                      fontWeight: FontWeight.w900,
                      height: 1.2,
                    ),
                  ),
                  const SizedBox(height: 20),
                  // Status stepper
                  Container(
                    padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 20),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceAround,
                      children: [
                        _stepIndicator(isDe ? 'Neu' : 'New', statusIndex >= 0),
                        _stepIndicator(isDe ? 'In Bearbeitung' : 'In progress', statusIndex >= 1),
                        _stepIndicator(isDe ? 'Erledigt' : 'Done', statusIndex >= 2),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  if (replyMessage != null) ...[
                    Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: const Color(0xFF0F2C24),
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(color: const Color(0xFF10B981)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isDe ? 'Antwort von FinTax' : 'Reply from FinTax',
                            style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 12, fontWeight: FontWeight.w800),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            replyMessage!,
                            style: const TextStyle(color: Colors.white, fontSize: 13.5, height: 1.35),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                  ],
                  if (toPay != null) ...[
                    Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Column(
                        children: [
                          _detailRow(isDe ? 'Zu zahlen' : 'To pay', toPay!),
                          const Divider(height: 20, color: AppColors.border),
                          _detailRow(isDe ? 'Fällig am' : 'Due on', dueOn ?? ''),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                  ],
                  if (toPay != null) ...[
                    ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF10B981),
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 16),
                        elevation: 0,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                      ),
                      onPressed: () {
                        AppSnackbar.success(context, isDe ? 'Als bezahlt markiert' : 'Marked as paid');
                      },
                      child: Text(
                        isDe ? 'Als bezahlt markieren' : 'Mark as paid',
                        style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800),
                      ),
                    ),
                    const SizedBox(height: 16),
                  ],
                  // Letter info card
                  Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(22),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Column(
                      children: [
                        _detailRow(isDe ? 'Datum des Briefs' : 'Date of letter', dateOfLetter),
                        const Divider(height: 24, color: AppColors.border),
                        _detailRow(isDe ? 'Erhalten am' : 'When did you receive the letter', receivedDate),
                        const Divider(height: 24, color: AppColors.border),
                        _detailRow(isDe ? 'Aktenzeichen / Steuer-ID' : 'Reference / tax number', referenceNo),
                        const Divider(height: 24, color: AppColors.border),
                        _detailRow(isDe ? 'Frist' : 'Deadline', deadline),
                        const Divider(height: 24, color: AppColors.border),
                        _detailRow(isDe ? 'Was zu tun ist' : 'What should we do', whatToDo),
                      ],
                    ),
                  ),
                  const SizedBox(height: 20),
                  OutlinedButton(
                    onPressed: () {
                      AppSnackbar.success(context, isDe ? 'Dokument wird geöffnet...' : 'Opening document...');
                    },
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.textPrimary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                      padding: const EdgeInsets.symmetric(vertical: 16),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.description_outlined, color: Color(0xFF10B981), size: 20),
                        const SizedBox(width: 8),
                        Text(
                          isDe ? 'Dokument ansehen' : 'View document',
                          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: Color(0xFF10B981)),
                        ),
                      ],
                    ),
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

  Widget _stepIndicator(String label, bool active) {
    return Column(
      children: [
        Container(
          width: 14,
          height: 14,
          decoration: BoxDecoration(
            color: active ? const Color(0xFF10B981) : AppColors.borderStrong,
            shape: BoxShape.circle,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          label,
          style: TextStyle(
            color: active ? AppColors.textPrimary : AppColors.textSecondary,
            fontSize: 12,
            fontWeight: active ? FontWeight.w800 : FontWeight.w600,
          ),
        ),
      ],
    );
  }

  Widget _detailRow(String label, String value) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w600)),
        Text(value, style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5, fontWeight: FontWeight.w800)),
      ],
    );
  }
}
