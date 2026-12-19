import 'dart:io';
import 'dart:typed_data';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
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
  // Query from FinTax (red box) – answer with text and/or a file
  final bool hasOpenQuery;
  final String? queryMessage;
  final String? queryBy;
  final String? queryAt;
  final String? clientAnswer;
  final String? clientAnswerAt;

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
    this.hasOpenQuery = false,
    this.queryMessage,
    this.queryBy,
    this.queryAt,
    this.clientAnswer,
    this.clientAnswerAt,
  });

  @override
  State<LetterDetailScreen> createState() => _LetterDetailScreenState();
}

class _LetterDetailScreenState extends State<LetterDetailScreen> {
  late bool _isPaid;
  late int _statusIndex;
  bool _markingPaid = false;
  bool _openingDoc = false;
  late bool _hasOpenQuery;
  bool _answerSent = false;
  bool _sendingAnswer = false;
  final TextEditingController _answerCtrl = TextEditingController();
  String? _answerFileName;
  Uint8List? _answerFileBytes;
  final ImagePicker _picker = ImagePicker();

  @override
  void dispose() {
    _answerCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickAnswerFile(bool isDe) async {
    await showModalBottomSheet(
      context: context,
      backgroundColor: AppColors.surface,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.camera_alt_rounded, color: AppColors.primary),
              title: Text(isDe ? 'Foto aufnehmen' : 'Take photo'),
              onTap: () async {
                Navigator.pop(ctx);
                final photo = await _picker.pickImage(source: ImageSource.camera, imageQuality: 85);
                if (photo != null) {
                  final b = await photo.readAsBytes();
                  if (mounted) setState(() { _answerFileName = photo.name; _answerFileBytes = b; });
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.attach_file_rounded, color: AppColors.primary),
              title: Text(isDe ? 'Datei oder PDF wählen' : 'Choose file or PDF'),
              onTap: () async {
                Navigator.pop(ctx);
                final res = await FilePicker.platform.pickFiles(
                  type: FileType.custom,
                  allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
                  withData: true,
                );
                if (res != null && res.files.isNotEmpty) {
                  final pf = res.files.first;
                  Uint8List? b = pf.bytes;
                  if (b == null && pf.path != null && pf.path!.isNotEmpty) b = await File(pf.path!).readAsBytes();
                  if (b != null && mounted) setState(() { _answerFileName = pf.name; _answerFileBytes = b; });
                }
              },
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _sendAnswer(bool isDe) async {
    final txt = _answerCtrl.text.trim();
    if (_sendingAnswer || (txt.isEmpty && _answerFileBytes == null) || widget.letterId == null) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _sendingAnswer = true);
    final res = await ApiService.answerCorrespondenceQuery(
      widget.letterId!,
      answer: txt,
      fileBytes: _answerFileBytes,
      fileName: _answerFileName,
    );
    if (!mounted) return;
    setState(() => _sendingAnswer = false);
    if (res['success'] == true) {
      setState(() {
        _hasOpenQuery = false;
        _answerSent = true;
        _statusIndex = 1;
      });
      AppSnackbar.success(context, isDe ? 'Antwort an FinTax gesendet' : 'Answer sent to FinTax');
    } else {
      AppSnackbar.error(context, (res['error'] ?? (isDe ? 'Senden fehlgeschlagen' : 'Sending failed')).toString());
    }
  }

  Widget _queryBox(bool isDe) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFFFEF2F2),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: const Color(0xFFFCA5A5)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            isDe ? '💬 Rückfrage von FinTax' : '💬 Query from FinTax',
            style: const TextStyle(color: Color(0xFFB91C1C), fontSize: 14, fontWeight: FontWeight.w900),
          ),
          if ((widget.queryBy ?? '').isNotEmpty || (widget.queryAt ?? '').isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                '${isDe ? 'von' : 'from'} ${widget.queryBy ?? 'FinTax'}${(widget.queryAt ?? '').isNotEmpty ? ' ${isDe ? 'am' : 'on'} ${_fmtShort(widget.queryAt!)}' : ''}',
                style: const TextStyle(color: AppColors.textSecondary, fontSize: 11.5),
              ),
            ),
          const SizedBox(height: 8),
          Text(
            widget.queryMessage ?? '',
            style: const TextStyle(color: AppColors.textPrimary, fontSize: 14, fontWeight: FontWeight.w600, height: 1.35),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _answerCtrl,
            minLines: 2,
            maxLines: 5,
            decoration: InputDecoration(
              hintText: isDe ? 'Ihre Antwort' : 'Your answer',
              filled: true,
              fillColor: Colors.white,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
            ),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: _sendingAnswer ? null : () => _pickAnswerFile(isDe),
                  style: OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 12)),
                  child: Text(
                    _answerFileName ?? (isDe ? '📷 Foto oder Datei anhängen' : '📷 Attach photo or file'),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.center,
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: ElevatedButton(
                  onPressed: _sendingAnswer ? null : () => _sendAnswer(isDe),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFFB91C1C),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 12),
                  ),
                  child: Text(
                    _sendingAnswer ? (isDe ? 'Sende...' : 'Sending...') : (isDe ? 'Antwort senden' : 'Send answer'),
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  String _fmtShort(String iso) {
    final dt = DateTime.tryParse(iso);
    if (dt == null) return iso;
    final l = dt.toLocal();
    return '${l.day.toString().padLeft(2, '0')}/${l.month.toString().padLeft(2, '0')}/${l.year}';
  }

  @override
  void initState() {
    super.initState();
    _isPaid = widget.isPaid;
    _hasOpenQuery = widget.hasOpenQuery;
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
          _markingPaid = false;
        });
        AppSnackbar.success(context, isDe ? 'Als bezahlt markiert' : 'Marked as paid');
        return;
      }
    }
    if (!mounted) return;
    setState(() {
      _markingPaid = false;
    });
    AppSnackbar.error(context, isDe ? 'Speichern fehlgeschlagen' : 'Saving failed');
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
                      if (_hasOpenQuery && widget.letterId != null) ...[
                        _queryBox(isDe),
                        const SizedBox(height: 16),
                      ] else if (_answerSent || ((widget.clientAnswerAt ?? '').isNotEmpty && _statusIndex < 2)) ...[
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF0FDF4),
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: const Color(0xFFBBF7D0)),
                          ),
                          child: Text(
                            _answerSent
                                ? (isDe ? 'Ihre Antwort wurde an FinTax gesendet.' : 'Your answer was sent to FinTax.')
                                : '${isDe ? 'Ihre Antwort' : 'Your answer'}: ${widget.clientAnswer ?? (isDe ? '(Datei)' : '(file)')}',
                            style: const TextStyle(color: Color(0xFF166534), fontWeight: FontWeight.w700),
                          ),
                        ),
                        const SizedBox(height: 16),
                      ],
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
