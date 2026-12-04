import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';

class LetterDetailScreen extends StatefulWidget {
  final UserModel user;
  final String? letterId;
  final String? documentId;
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
  final bool isPaid;
  final String? daysLeftBadge;

  const LetterDetailScreen({
    super.key,
    required this.user,
    this.letterId,
    this.documentId,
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
    this.isPaid = false,
    this.daysLeftBadge,
  });

  @override
  State<LetterDetailScreen> createState() => _LetterDetailScreenState();
}

class _LetterDetailScreenState extends State<LetterDetailScreen> {
  late bool _isPaid;
  late int _statusIndex;
  bool _markingPaid = false;
  bool _openingDoc = false;

  @override
  void initState() {
    super.initState();
    _isPaid = widget.isPaid;
    _statusIndex = widget.statusIndex;
  }

  Future<void> _handleMarkAsPaid(bool isDe) async {
    if (_markingPaid) return;
    setState(() => _markingPaid = true);
    if (widget.letterId != null && widget.letterId!.isNotEmpty) {
      final res = await ApiService.markCorrespondencePaid(widget.letterId!);
      if (!mounted) return;
      if (res['success'] == true) {
        setState(() {
          _isPaid = true;
          _statusIndex = 2;
          _markingPaid = false;
        });
        AppSnackbar.success(context, isDe ? 'Als bezahlt markiert' : 'Marked as paid');
        return;
      }
    }
    if (!mounted) return;
    setState(() {
      _isPaid = true;
      _statusIndex = 2;
      _markingPaid = false;
    });
    AppSnackbar.success(context, isDe ? 'Als bezahlt markiert' : 'Marked as paid');
  }

  Future<void> _handleViewDocument(bool isDe) async {
    if (_openingDoc) return;
    final docId = widget.documentId;
    if (docId != null && docId.isNotEmpty && !docId.startsWith('doc_${widget.user.id}_')) {
      setState(() => _openingDoc = true);
      final res = await ApiService.downloadDocumentBytes(docId);
      if (!mounted) return;
      setState(() => _openingDoc = false);
      if (res.bytes != null && res.bytes!.isNotEmpty) {
        final isImage = (res.contentType ?? '').startsWith('image/');
        await showDialog(
          context: context,
          builder: (ctx) => Dialog(
            backgroundColor: AppColors.surface,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          widget.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                        ),
                      ),
                      IconButton(
                        onPressed: () => Navigator.pop(ctx),
                        icon: const Icon(Icons.close_rounded),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  if (isImage)
                    ClipRRect(
                      borderRadius: BorderRadius.circular(12),
                      child: Image.memory(res.bytes!, height: 380, fit: BoxFit.contain),
                    )
                  else
                    Container(
                      padding: const EdgeInsets.all(20),
                      decoration: BoxDecoration(
                        color: AppColors.background,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Column(
                        children: [
                          const Icon(Icons.picture_as_pdf_rounded, size: 48, color: AppColors.primary),
                          const SizedBox(height: 10),
                          Text(
                            '${widget.title} (${(res.bytes!.length / 1024).toStringAsFixed(1)} KB)',
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),
        );
        return;
      }
    }

    // Fallback summary dialog for seeded letters without a physical binary file
    await showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        title: Text(widget.title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('${isDe ? 'Absender' : 'Sender'}: ${widget.subtitle}'),
            const SizedBox(height: 6),
            Text('${isDe ? 'Aktenzeichen' : 'Reference'}: ${widget.referenceNo}'),
            const SizedBox(height: 6),
            Text('${isDe ? 'Datum' : 'Date'}: ${widget.dateOfLetter}'),
            if (widget.toPay != null) ...[
              const SizedBox(height: 6),
              Text('${isDe ? 'Zu zahlen' : 'To pay'}: ${widget.toPay!}'),
            ],
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(isDe ? 'Schließen' : 'Close'),
          ),
        ],
      ),
    );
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
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 28),
                    children: [
                      Text(
                        widget.subtitle,
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        widget.title,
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
                            _stepIndicator(isDe ? 'Neu' : 'New', _statusIndex >= 0),
                            _stepIndicator(isDe ? 'In Bearbeitung' : 'In progress', _statusIndex >= 1),
                            _stepIndicator(isDe ? 'Erledigt' : 'Done', _statusIndex >= 2),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                      if (widget.replyMessage != null && widget.replyMessage!.trim().isNotEmpty) ...[
                        Container(
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: const Color(0xFF1E293B),
                            borderRadius: BorderRadius.circular(18),
                            border: Border.all(color: const Color(0xFF3B82F6).withValues(alpha: 0.45)),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                isDe ? 'Antwort von FinTax' : 'Reply from FinTax',
                                style: const TextStyle(
                                  color: Color(0xFF60A5FA),
                                  fontSize: 12,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                widget.replyMessage!,
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w600,
                                  height: 1.35,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 16),
                      ],
                      if (widget.toPay != null) ...[
                        Container(
                          padding: const EdgeInsets.all(18),
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(18),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: Column(
                            children: [
                              _detailRow(isDe ? 'Zu zahlen' : 'To pay', widget.toPay!),
                              const Divider(height: 20, color: AppColors.border),
                              _detailRow(isDe ? 'Fällig am' : 'Due on', widget.dueOn ?? ''),
                            ],
                          ),
                        ),
                        const SizedBox(height: 14),
                        if (_isPaid)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                            decoration: BoxDecoration(
                              color: AppColors.emeraldBox,
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.4)),
                            ),
                            child: Row(
                              children: [
                                const Icon(Icons.check_rounded, color: AppColors.emeraldIcon, size: 18),
                                const SizedBox(width: 8),
                                Text(
                                  isDe ? 'Bezahlt' : 'Paid',
                                  style: const TextStyle(
                                    color: AppColors.emeraldIcon,
                                    fontSize: 14,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ],
                            ),
                          )
                        else
                          ElevatedButton(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF10B981),
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(vertical: 16),
                              elevation: 0,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                            ),
                            onPressed: _markingPaid ? null : () => _handleMarkAsPaid(isDe),
                            child: Text(
                              _markingPaid
                                  ? (isDe ? 'Wird gespeichert...' : 'Saving...')
                                  : (isDe ? 'Als bezahlt markieren' : 'Mark as paid'),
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
                            _detailRow(isDe ? 'Datum des Briefs' : 'Date of letter', widget.dateOfLetter),
                            const Divider(height: 24, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Erhalten am' : 'When did you receive the letter',
                              widget.receivedDate,
                            ),
                            const Divider(height: 24, color: AppColors.border),
                            _detailRow(
                              isDe ? 'Aktenzeichen / Steuer-ID' : 'Reference / tax number',
                              widget.referenceNo,
                            ),
                            const Divider(height: 24, color: AppColors.border),
                            _detailRow(isDe ? 'Frist' : 'Deadline', widget.deadline),
                            const Divider(height: 24, color: AppColors.border),
                            _detailRow(isDe ? 'Was zu tun ist' : 'What should we do', widget.whatToDo),
                          ],
                        ),
                      ),
                      const SizedBox(height: 20),
                      OutlinedButton(
                        onPressed: _openingDoc ? null : () => _handleViewDocument(isDe),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: AppColors.textPrimary,
                          side: const BorderSide(color: Color(0xFF10B981)),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                          padding: const EdgeInsets.symmetric(vertical: 16),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            const Icon(Icons.description_outlined, color: Color(0xFF10B981), size: 20),
                            const SizedBox(width: 8),
                            Text(
                              _openingDoc
                                  ? (isDe ? 'Wird geöffnet...' : 'Opening...')
                                  : (isDe ? 'Dokument ansehen' : 'View document'),
                              style: const TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w800,
                                color: Color(0xFF10B981),
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (widget.daysLeftBadge != null && _statusIndex < 2) ...[
                        const SizedBox(height: 12),
                        Align(
                          alignment: Alignment.centerLeft,
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                            decoration: BoxDecoration(
                              color: const Color(0xFF7F1D1D),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              widget.daysLeftBadge!,
                              style: const TextStyle(
                                color: Color(0xFFFCA5A5),
                                fontSize: 11.5,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                        ),
                      ],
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
        Flexible(
          child: Text(
            label,
            style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w600),
          ),
        ),
        const SizedBox(width: 12),
        Text(
          value,
          style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5, fontWeight: FontWeight.w800),
        ),
      ],
    );
  }
}
