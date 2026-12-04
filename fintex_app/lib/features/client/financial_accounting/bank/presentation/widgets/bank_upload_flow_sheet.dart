import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../../../../../../core/theme/app_colors.dart';
import '../../../../../../core/widgets/app_snackbar.dart';
import '../../logic/controllers/bank_controller.dart';
import '../../models/bank_model.dart';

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
}) async {
  final picker = ImagePicker();

  final source = await showModalBottomSheet<String>(
    context: context,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
    ),
    builder: (ctx) => Padding(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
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
            isDe
                ? 'Kontoauszüge und Belege über denselben Button hochladen'
                : 'Upload statements and receipts through the same button',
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
      final action = await showDialog<String>(
        context: context,
        builder: (dCtx) => StatefulBuilder(
          builder: (dCtx, setDState) => AlertDialog(
            backgroundColor: AppColors.surface,
            title: Text(
              isDe ? 'Scanner (${pages.length} Seite/n)' : 'Scanner (${pages.length} page/s)',
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
            ),
            content: SizedBox(
              width: 300,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  for (int i = 0; i < pages.length; i++)
                    ListTile(
                      dense: true,
                      leading: const Icon(Icons.image_rounded, color: AppColors.blueIcon),
                      title: Text('Page ${i + 1}: ${pages[i].name}', maxLines: 1, overflow: TextOverflow.ellipsis),
                      trailing: IconButton(
                        icon: const Icon(Icons.delete_outline, color: AppColors.error, size: 18),
                        onPressed: () {
                          setDState(() => pages.removeAt(i));
                          if (pages.isEmpty) Navigator.pop(dCtx, 'cancel');
                        },
                      ),
                    ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(dCtx, 'more'),
                child: Text(isDe ? '+ Weitere Seite' : '+ Take another page'),
              ),
              ElevatedButton(
                onPressed: () => Navigator.pop(dCtx, 'done'),
                style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary, foregroundColor: Colors.white),
                child: Text(isDe ? 'Fertig' : 'Done'),
              ),
            ],
          ),
        ),
      );
      if (action != 'more') break;
    }
    if (pages.isEmpty || !context.mounted) return null;
    // Ask format: 1 searchable OCR PDF vs separate images
    final format = await showDialog<String>(
      context: context,
      builder: (fCtx) => AlertDialog(
        backgroundColor: AppColors.surface,
        title: Text(isDe ? 'Format wählen' : 'Choose format', style: const TextStyle(fontWeight: FontWeight.w800)),
        content: Text(
          isDe
              ? 'Als ein durchsuchbares OCR-PDF (empfohlen) oder als einzelne Bilder hochladen?'
              : 'Upload as one searchable PDF with OCR (recommended) or separate images?',
          style: const TextStyle(fontSize: 13, color: AppColors.textSecondary),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(fCtx, 'images'),
            child: Text(isDe ? 'Einzelne Bilder' : 'Separate images'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(fCtx, 'pdf'),
            style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary, foregroundColor: Colors.white),
            child: Text(isDe ? 'OCR-PDF (Empfohlen)' : 'OCR PDF (Recommended)'),
          ),
        ],
      ),
    );
    if (format == null) return null;
    for (int i = 0; i < pages.length; i++) {
      final bytes = await pages[i].readAsBytes();
      final fname = format == 'pdf' && i == 0
          ? 'Scan_${month}_${year}_OCR.pdf'
          : pages[i].name;
      final detected = await controller.classifyFile(bytes, fname);
      candidates.add(_UploadCandidate(filename: fname, bytes: bytes, type: detected));
      if (format == 'pdf') break;
    }
  } else if (source == 'gallery') {
    final picked = await picker.pickMultiImage(imageQuality: 88);
    if (picked.isEmpty) return null;
    for (final p in picked) {
      final bytes = await p.readAsBytes();
      final detected = await controller.classifyFile(bytes, p.name);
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
      final detected = await controller.classifyFile(bytes, pf.name);
      candidates.add(_UploadCandidate(filename: pf.name, bytes: bytes, type: detected));
    }
  }

  if (candidates.isEmpty || !context.mounted) return null;

  // Step 2: "What did you upload?" — confirm or switch type per file
  final confirmed = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
    ),
    builder: (cCtx) => StatefulBuilder(
      builder: (cCtx, setCState) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              isDe ? 'Was haben Sie hochgeladen?' : 'What did you upload?',
              style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w900),
            ),
            const SizedBox(height: 4),
            Text(
              isDe
                  ? 'Automatisch erkannt – bei Bedarf pro Datei umschalten:'
                  : 'Classified automatically – confirm or switch type per file:',
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
            ),
            const SizedBox(height: 14),
            for (final cand in candidates)
              Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.border),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        cand.filename,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                      ),
                    ),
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
                  ],
                ),
              ),
            const SizedBox(height: 10),
            ElevatedButton(
              onPressed: () => Navigator.pop(cCtx, true),
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.primary,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 14),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              ),
              child: Text(
                isDe ? 'Bestätigen & Hochladen' : 'Confirm & Upload',
                style: const TextStyle(fontWeight: FontWeight.w800),
              ),
            ),
          ],
        ),
      ),
    ),
  );

  if (confirmed != true || !context.mounted) return null;

  int okCount = 0;
  String? uploadedDocId;
  for (final cand in candidates) {
    final ok = await controller.uploadClassified(
      bytes: cand.bytes,
      filename: cand.filename,
      type: cand.type,
      account: account,
      month: month,
      year: year,
    );
    if (ok) {
      okCount++;
      uploadedDocId = controller.lastUploadedDocumentId ?? uploadedDocId;
    }
  }

  if (!context.mounted) return uploadedDocId;
  if (okCount > 0) {
    AppSnackbar.success(
      context,
      isDe ? '$okCount Datei(en) hochgeladen' : '$okCount file(s) uploaded',
    );
  } else {
    AppSnackbar.error(context, isDe ? 'Upload fehlgeschlagen' : 'Upload failed');
  }
  return uploadedDocId;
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
