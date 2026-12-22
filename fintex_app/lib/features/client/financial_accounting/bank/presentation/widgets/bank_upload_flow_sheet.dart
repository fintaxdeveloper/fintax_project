import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../../../../../../core/theme/app_colors.dart';
import '../../../../../../core/widgets/app_snackbar.dart';
import '../../logic/controllers/bank_controller.dart';
import '../../models/bank_model.dart';
import '../../repositories/bank_repository.dart';

class _UploadCandidate {
  final String filename;
  final List<int> bytes;
  String type; // 'statement' | 'receipt'
  _UploadCandidate({required this.filename, required this.bytes, required this.type});
}

Future<String?> showBankUploadFlowSheet({
  required BuildContext context,
  required BankController controller,
  required BankAccountSlotModel account,
  required int month, // 1-12
  required int year,
  required bool isDe,
  String? forcedType, // 'statement' | 'receipt'
}) async {
  final picker = ImagePicker();

  final source = await showModalBottomSheet<String>(
    context: context,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
    ),
    builder: (ctx) => Padding(
      // + system navigation bar height, so the buttons are not hidden behind the phone's buttons
      padding: EdgeInsets.fromLTRB(20, 18, 20, 24 + MediaQuery.of(ctx).viewPadding.bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            '${account.bankName} ··· ${account.last4}',
            style: const TextStyle(color: AppColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 4),
          Text(
            forcedType == 'statement'
                ? (isDe ? 'Kontoauszug hochladen (PDF/CSV)' : 'Upload bank statement (PDF/CSV)')
                : forcedType == 'receipt'
                    ? (isDe ? 'Beleg(e) hochladen' : 'Upload receipt(s)')
                    : (isDe
                        ? 'Kontoauszüge und Belege über denselben Button hochladen'
                        : 'Upload statements and receipts through the same button'),
            style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              _sourceTile(ctx, Icons.camera_alt_rounded, isDe ? 'Kamera' : 'Camera', 'camera'),
              const SizedBox(width: 10),
              _sourceTile(ctx, Icons.photo_library_rounded, isDe ? 'Galerie' : 'Gallery', 'gallery'),
              const SizedBox(width: 10),
              _sourceTile(ctx, Icons.picture_as_pdf_rounded, isDe ? 'Datei (PDF/CSV)' : 'File (PDF/CSV)', 'file'),
            ],
          ),
        ],
      ),
    ),
  );

  if (source == null || !context.mounted) return null;

  final List<_UploadCandidate> candidates = [];

  if (source == 'camera') {
    final pages = <XFile>[];
    while (true) {
      final photo = await picker.pickImage(source: ImageSource.camera, imageQuality: 88);
      if (photo == null) break;
      pages.add(photo);
      if (!context.mounted) return null;
      final action = await showModalBottomSheet<String>(
        context: context,
        isScrollControlled: true,
        backgroundColor: AppColors.surface,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
        ),
        builder: (dCtx) => StatefulBuilder(
          builder: (dCtx, setDState) => Padding(
            padding: EdgeInsets.fromLTRB(20, 18, 20, 24 + MediaQuery.of(dCtx).viewPadding.bottom),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: AppColors.blueBox,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(Icons.photo_camera_rounded, color: AppColors.blueIcon, size: 19),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isDe
                                ? 'Kamera-Scanner (${pages.length} ${pages.length == 1 ? 'Seite' : 'Seiten'})'
                                : 'Camera Scanner (${pages.length} ${pages.length == 1 ? 'page' : 'pages'})',
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16, color: AppColors.textPrimary),
                          ),
                          Text(
                            isDe
                                ? 'Alle aufgenommenen Bilder werden hier angezeigt'
                                : 'All captured pages are shown below',
                            style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                SizedBox(
                  height: 138,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: pages.length,
                    separatorBuilder: (_, __) => const SizedBox(width: 10),
                    itemBuilder: (_, i) => Stack(
                      children: [
                        Container(
                          width: 104,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: AppColors.border),
                            color: AppColors.background,
                          ),
                          clipBehavior: Clip.antiAlias,
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Expanded(
                                child: Image.file(
                                  File(pages[i].path),
                                  fit: BoxFit.cover,
                                  errorBuilder: (_, __, ___) => const Center(
                                    child: Icon(Icons.image_rounded, color: AppColors.blueIcon, size: 32),
                                  ),
                                ),
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 6),
                                color: AppColors.surface,
                                child: Text(
                                  isDe ? 'Seite ${i + 1}' : 'Page ${i + 1}',
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: AppColors.textPrimary),
                                ),
                              ),
                            ],
                          ),
                        ),
                        Positioned(
                          top: 4,
                          right: 4,
                          child: GestureDetector(
                            onTap: () {
                              setDState(() => pages.removeAt(i));
                              if (pages.isEmpty) Navigator.pop(dCtx, 'cancel');
                            },
                            child: Container(
                              width: 24,
                              height: 24,
                              decoration: const BoxDecoration(
                                color: Color(0xFFEF4444),
                                shape: BoxShape.circle,
                              ),
                              child: const Icon(Icons.close_rounded, color: Colors.white, size: 15),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () => Navigator.pop(dCtx, 'more'),
                        icon: const Icon(Icons.add_a_photo_rounded, size: 17),
                        label: Text(
                          isDe ? 'Weitere Seite' : 'Add page',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: AppColors.primary,
                          side: const BorderSide(color: AppColors.primary),
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: ElevatedButton.icon(
                        onPressed: () => Navigator.pop(dCtx, 'done'),
                        icon: const Icon(Icons.check_rounded, size: 18),
                        label: Text(
                          isDe ? 'Fertig (${pages.length})' : 'Done (${pages.length})',
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primary,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      );
      if (action != 'more') break;
    }
    if (pages.isEmpty || !context.mounted) return null;
    for (int i = 0; i < pages.length; i++) {
      final bytes = await pages[i].readAsBytes();
      final fname = pages.length > 1
          ? 'Scan_${month}_${year}_p${i + 1}_${pages[i].name}'
          : pages[i].name;
      final detected = forcedType ?? await controller.classifyFile(bytes, fname);
      candidates.add(_UploadCandidate(filename: fname, bytes: bytes, type: detected));
    }
  } else if (source == 'gallery') {
    final picked = await picker.pickMultiImage(imageQuality: 88);
    if (picked.isEmpty) return null;
    for (final p in picked) {
      final bytes = await p.readAsBytes();
      final detected = forcedType ?? await controller.classifyFile(bytes, p.name);
      candidates.add(_UploadCandidate(filename: p.name, bytes: bytes, type: detected));
    }
  } else {
    final picked = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['pdf', 'csv', 'jpg', 'jpeg', 'png'],
      allowMultiple: true,
      withData: true,
    );
    if (picked == null || picked.files.isEmpty) return null;
    for (final pf in picked.files) {
      var bytes = pf.bytes;
      if (bytes == null && pf.path != null && pf.path!.isNotEmpty) {
        bytes = await File(pf.path!).readAsBytes();
      }
      if (bytes == null) continue;
      final detected = forcedType ?? await controller.classifyFile(bytes, pf.name);
      candidates.add(_UploadCandidate(filename: pf.name, bytes: bytes, type: detected));
    }
  }

  if (candidates.isEmpty || !context.mounted) return null;

  // Step 2: Confirmation before uploading
  final confirmed = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
    ),
    builder: (cCtx) => StatefulBuilder(
      builder: (cCtx, setCState) => Padding(
        padding: EdgeInsets.fromLTRB(20, 20, 20, 24 + MediaQuery.of(cCtx).viewPadding.bottom),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              forcedType != null
                  ? (isDe ? 'Wirklich absenden?' : 'Are you sure you want to submit?')
                  : (isDe ? 'Was haben Sie hochgeladen?' : 'What did you upload?'),
              style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w900),
            ),
            const SizedBox(height: 4),
            Text(
              forcedType != null
                  ? (isDe
                      ? '${candidates.length} Datei(en) für ${forcedType == 'statement' ? 'Kontoauszug' : 'Belege'} hochladen:'
                      : '${candidates.length} file(s) ready to submit as ${forcedType == 'statement' ? 'Bank Statement' : 'Receipt'}:')
                  : (isDe
                      ? 'Automatisch erkannt – bei Bedarf pro Datei umschalten:'
                      : 'Classified automatically – confirm or switch type per file:'),
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
            ),
            const SizedBox(height: 14),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 240),
              child: SingleChildScrollView(
                child: Column(
                  children: [
                    for (final cand in candidates)
                      Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: AppColors.background,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Row(
                          children: [
                            const Icon(Icons.insert_drive_file_rounded, size: 18, color: AppColors.blueIcon),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                cand.filename,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                              ),
                            ),
                            if (forcedType == null) ...[
                              const SizedBox(width: 8),
                              ChoiceChip(
                                label: Text(isDe ? 'Auszug' : 'Statement', style: const TextStyle(fontSize: 11)),
                                selected: cand.type == 'statement',
                                onSelected: (_) => setCState(() => cand.type = 'statement'),
                              ),
                              const SizedBox(width: 6),
                              ChoiceChip(
                                label: Text(isDe ? 'Beleg' : 'Receipt', style: const TextStyle(fontSize: 11)),
                                selected: cand.type == 'receipt',
                                onSelected: (_) => setCState(() => cand.type = 'receipt'),
                              ),
                            ] else ...[
                              const SizedBox(width: 8),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                decoration: BoxDecoration(
                                  color: AppColors.blueBox,
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Text(
                                  forcedType == 'statement'
                                      ? (isDe ? 'Kontoauszug' : 'Statement')
                                      : (isDe ? 'Beleg' : 'Receipt'),
                                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: AppColors.blueIcon),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => Navigator.pop(cCtx, false),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.textSecondary,
                      side: const BorderSide(color: AppColors.border),
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: Text(
                      isDe ? 'Abbrechen' : 'Cancel',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  flex: 2,
                  child: ElevatedButton(
                    onPressed: () => Navigator.pop(cCtx, true),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: Text(
                      forcedType != null
                          ? (isDe ? 'Ja, absenden' : 'Yes, submit')
                          : (isDe ? 'Bestätigen & Hochladen' : 'Confirm & Upload'),
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    ),
  );

  if (confirmed != true || !context.mounted) return null;

  // Step 3: upload with a blocking progress dialog (large PDFs can take a minute)
  final progress = ValueNotifier<int>(0);
  final navigator = Navigator.of(context, rootNavigator: true);
  showDialog<void>(
    context: context,
    barrierDismissible: false,
    useRootNavigator: true,
    builder: (_) => PopScope(
      canPop: false,
      child: _UploadProgressDialog(progress: progress, candidates: candidates, isDe: isDe),
    ),
  );

  final results = <_FileResult>[];
  String? uploadedDocId;
  try {
    for (int i = 0; i < candidates.length; i++) {
      progress.value = i;
      final cand = candidates[i];
      BankUploadResult result;
      try {
        await controller.uploadClassified(
          bytes: cand.bytes,
          filename: cand.filename,
          type: cand.type,
          account: account,
          month: month,
          year: year,
        );
        result = controller.lastUploadResult ??
            BankUploadResult(ok: false, error: isDe ? 'Keine Antwort vom Server' : 'No answer from the server');
      } catch (e) {
        result = BankUploadResult(ok: false, error: e.toString());
      }
      results.add(_FileResult(cand, result));
      if (result.ok && !result.duplicate) {
        uploadedDocId = controller.lastUploadedDocumentId ?? uploadedDocId;
      }
    }
  } finally {
    progress.value = candidates.length;
    if (navigator.canPop()) navigator.pop();
    // dispose only after the closing animation, the dialog still listens until then
    Future.delayed(const Duration(milliseconds: 600), progress.dispose);
  }

  if (!context.mounted) return uploadedDocId;

  final okCount = results.where((r) => r.result.ok && !r.result.duplicate).length;
  final dupCount = results.where((r) => r.result.duplicate).length;
  final errCount = results.where((r) => !r.result.ok).length;

  // short snackbar + a result sheet with the details per file
  if (errCount == 0 && dupCount == 0) {
    AppSnackbar.success(
      context,
      isDe ? '$okCount Datei(en) erfolgreich hochgeladen' : '$okCount file(s) uploaded successfully',
    );
  } else if (okCount == 0 && errCount > 0 && dupCount == 0) {
    AppSnackbar.error(context, isDe ? 'Upload fehlgeschlagen' : 'Upload failed');
  } else {
    AppSnackbar.warning(
      context,
      isDe ? 'Upload abgeschlossen – bitte Hinweise prüfen' : 'Upload finished – please check the notes',
    );
  }

  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
    ),
    builder: (rCtx) => _UploadResultSheet(
      results: results,
      isDe: isDe,
      chosenMonth: month,
      chosenYear: year,
      okCount: okCount,
      dupCount: dupCount,
      errCount: errCount,
    ),
  );

  return uploadedDocId;
}

class _FileResult {
  final _UploadCandidate candidate;
  final BankUploadResult result;
  _FileResult(this.candidate, this.result);
}

const _monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const _monthsDe = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

String _monthLabel(int? month, int? year, bool isDe) {
  if (month == null || year == null || month < 1 || month > 12) return '';
  return '${(isDe ? _monthsDe : _monthsEn)[month - 1]} $year';
}

class _UploadProgressDialog extends StatelessWidget {
  final ValueNotifier<int> progress;
  final List<_UploadCandidate> candidates;
  final bool isDe;
  const _UploadProgressDialog({required this.progress, required this.candidates, required this.isDe});

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: AppColors.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 28, 24, 24),
        child: ValueListenableBuilder<int>(
          valueListenable: progress,
          builder: (_, i, __) {
            final total = candidates.length;
            final current = i < total ? i : total - 1;
            final name = total > 0 ? candidates[current].filename : '';
            return Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const SizedBox(
                  width: 54,
                  height: 54,
                  child: CircularProgressIndicator(strokeWidth: 4.5, color: AppColors.primary),
                ),
                const SizedBox(height: 18),
                Text(
                  isDe ? 'Wird hochgeladen…' : 'Uploading…',
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: AppColors.textPrimary),
                ),
                const SizedBox(height: 6),
                if (total > 1)
                  Text(
                    isDe ? 'Datei ${current + 1} von $total' : 'File ${current + 1} of $total',
                    style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.primary),
                  ),
                const SizedBox(height: 4),
                Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 12.5, color: AppColors.textSecondary),
                ),
                const SizedBox(height: 14),
                Text(
                  isDe
                      ? 'Bitte warten – große PDFs werden gelesen und können bis zu 1–2 Minuten dauern.'
                      : 'Please wait – large PDFs are being read and can take 1–2 minutes.',
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _UploadResultSheet extends StatelessWidget {
  final List<_FileResult> results;
  final bool isDe;
  final int chosenMonth;
  final int chosenYear;
  final int okCount;
  final int dupCount;
  final int errCount;
  const _UploadResultSheet({
    required this.results,
    required this.isDe,
    required this.chosenMonth,
    required this.chosenYear,
    required this.okCount,
    required this.dupCount,
    required this.errCount,
  });

  @override
  Widget build(BuildContext context) {
    final allOk = errCount == 0 && dupCount == 0;
    final allFailed = okCount == 0 && dupCount == 0;
    final Color headColor = allOk ? AppColors.success : (allFailed ? AppColors.error : AppColors.warning);
    final IconData headIcon = allOk ? Icons.check_circle_rounded : (allFailed ? Icons.error_rounded : Icons.warning_rounded);
    final String title = allOk
        ? (isDe ? 'Erfolgreich hochgeladen' : 'Uploaded successfully')
        : allFailed
            ? (isDe ? 'Upload fehlgeschlagen' : 'Upload failed')
            : (isDe ? 'Upload mit Hinweisen' : 'Upload finished with notes');

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(headIcon, color: headColor, size: 30),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    title,
                    style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: AppColors.textPrimary),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            ConstrainedBox(
              constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.5),
              child: SingleChildScrollView(
                child: Column(
                  children: [for (final r in results) _row(r)],
                ),
              ),
            ),
            const SizedBox(height: 12),
            ElevatedButton(
              onPressed: () => Navigator.pop(context),
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.primary,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 14),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              ),
              child: const Text('OK', style: TextStyle(fontWeight: FontWeight.w800)),
            ),
          ],
        ),
      ),
    );
  }

  Widget _row(_FileResult fr) {
    final r = fr.result;
    final isStatement = fr.candidate.type == 'statement';
    final typeLabel = isStatement ? (isDe ? 'Kontoauszug' : 'Bank statement') : (isDe ? 'Beleg' : 'Receipt');
    final saved = _monthLabel(r.savedMonth, r.savedYear, isDe);
    final chosen = _monthLabel(chosenMonth, chosenYear, isDe);
    final otherMonth = saved.isNotEmpty && (r.savedMonth != chosenMonth || r.savedYear != chosenYear);

    Color color;
    Color bg;
    IconData icon;
    String status;
    final notes = <String>[];
    if (!r.ok) {
      color = AppColors.error;
      bg = const Color(0xFFFEF2F2);
      icon = Icons.error_rounded;
      status = isDe ? 'Fehler – nicht hochgeladen' : 'Error – not uploaded';
      notes.add(r.error ?? (isDe ? 'Bitte später erneut versuchen.' : 'Please try again later.'));
    } else if (r.duplicate) {
      color = AppColors.warning;
      bg = const Color(0xFFFFFBEB);
      icon = Icons.content_copy_rounded;
      status = isDe ? 'Bereits vorhanden (Duplikat)' : 'Already uploaded (duplicate)';
      final orig = _monthLabel(r.duplicateMonth, r.duplicateYear, isDe);
      notes.add(orig.isNotEmpty
          ? (isDe ? 'Diese Datei wurde schon hochgeladen – sie steht unter $orig.' : 'This file was uploaded before – you find it under $orig.')
          : (isDe ? 'Diese Datei wurde schon hochgeladen und wird nicht doppelt gebucht.' : 'This file was uploaded before and is not booked twice.'));
    } else {
      color = AppColors.success;
      bg = const Color(0xFFF0FDF4);
      icon = Icons.check_circle_rounded;
      status = isDe ? '$typeLabel hochgeladen' : '$typeLabel uploaded';
      if (saved.isNotEmpty) {
        notes.add(isDe ? 'Gespeichert unter $saved.' : 'Saved under $saved.');
      }
      if (otherMonth) {
        notes.add(isDe
            ? 'Hinweis: Sie hatten $chosen gewählt – das Datum im Dokument ist $saved.'
            : 'Note: you chose $chosen – the date in the document is $saved.');
      }
    }

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: color, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  fr.candidate.filename,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: AppColors.textPrimary),
                ),
                const SizedBox(height: 2),
                Text(status, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: color)),
                for (final n in notes)
                  Padding(
                    padding: const EdgeInsets.only(top: 3),
                    child: Text(n, style: const TextStyle(fontSize: 12, color: AppColors.textSecondary)),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

Widget _sourceTile(BuildContext ctx, IconData icon, String label, String value) {
  return Expanded(
    child: Material(
      color: AppColors.blueBox,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: () => Navigator.pop(ctx, value),
        borderRadius: BorderRadius.circular(14),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 6),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, color: AppColors.blueIcon, size: 22),
              const SizedBox(height: 5),
              Text(
                label,
                textAlign: TextAlign.center,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(color: AppColors.blueIcon, fontSize: 11.5, fontWeight: FontWeight.w700),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}
