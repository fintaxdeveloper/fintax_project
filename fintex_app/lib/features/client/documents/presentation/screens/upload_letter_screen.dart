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

class _SelectedLetterFile {
  final String name;
  final Uint8List bytes;

  const _SelectedLetterFile({required this.name, required this.bytes});
}

class UploadLetterScreen extends StatefulWidget {
  final UserModel user;
  const UploadLetterScreen({super.key, required this.user});

  @override
  State<UploadLetterScreen> createState() => _UploadLetterScreenState();
}

class _UploadLetterScreenState extends State<UploadLetterScreen> {
  final ImagePicker _picker = ImagePicker();
  final List<_SelectedLetterFile> _files = [];
  String _whatToDo = 'Please check';
  // when the client received the letter (objection deadlines depend on it)
  DateTime _receivedDate = DateTime.now();
  bool _submitting = false;

  Future<void> _showPickSourceModal(bool isDe) async {
    await showModalBottomSheet(
      context: context,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ListTile(
                leading: const Icon(Icons.camera_alt_rounded, color: AppColors.primary),
                title: Text(
                  isDe ? 'Foto aufnehmen (Kamera)' : 'Take photo (Camera)',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                onTap: () async {
                  Navigator.pop(ctx);
                  final photo = await _picker.pickImage(source: ImageSource.camera, imageQuality: 88);
                  if (photo != null) {
                    final bytes = await photo.readAsBytes();
                    if (mounted) {
                      setState(() => _files.add(_SelectedLetterFile(name: photo.name, bytes: bytes)));
                    }
                  }
                },
              ),
              ListTile(
                leading: const Icon(Icons.photo_library_rounded, color: AppColors.primary),
                title: Text(
                  isDe ? 'Aus Galerie wählen' : 'Choose from gallery',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                onTap: () async {
                  Navigator.pop(ctx);
                  final photos = await _picker.pickMultiImage(imageQuality: 88);
                  if (photos.isNotEmpty) {
                    final added = <_SelectedLetterFile>[];
                    for (final p in photos) {
                      added.add(_SelectedLetterFile(name: p.name, bytes: await p.readAsBytes()));
                    }
                    if (mounted) {
                      setState(() => _files.addAll(added));
                    }
                  }
                },
              ),
              ListTile(
                leading: const Icon(Icons.picture_as_pdf_rounded, color: AppColors.primary),
                title: Text(
                  isDe ? 'PDF oder Datei auswählen' : 'Choose PDF or file',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                onTap: () async {
                  Navigator.pop(ctx);
                  final res = await FilePicker.platform.pickFiles(
                    type: FileType.custom,
                    allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
                    allowMultiple: true,
                    withData: true,
                  );
                  if (res != null && res.files.isNotEmpty) {
                    final added = <_SelectedLetterFile>[];
                    for (final pf in res.files) {
                      Uint8List? b = pf.bytes;
                      if (b == null && pf.path != null && pf.path!.isNotEmpty) {
                        b = await File(pf.path!).readAsBytes();
                      }
                      if (b != null) {
                        added.add(_SelectedLetterFile(name: pf.name, bytes: b));
                      }
                    }
                    if (mounted && added.isNotEmpty) {
                      setState(() => _files.addAll(added));
                    }
                  }
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _handleReadLetter(bool isDe) async {
    if (_files.isEmpty) {
      await _showPickSourceModal(isDe);
      if (_files.isEmpty) return;
    }

    setState(() => _submitting = true);
    int okCount = 0;
    String? lastError;

    for (final f in _files) {
      final res = await ApiService.uploadCorrespondence(
        filename: f.name,
        bytes: f.bytes,
        clientId: widget.user.id,
        whatToDo: _whatToDo,
        receivedDate:
            '${_receivedDate.year}-${_receivedDate.month.toString().padLeft(2, '0')}-${_receivedDate.day.toString().padLeft(2, '0')}',
      );
      if (res['success'] == true) {
        okCount++;
      } else {
        lastError = res['error']?.toString();
      }
    }

    if (!mounted) return;
    setState(() => _submitting = false);

    if (okCount > 0) {
      AppSnackbar.success(
        context,
        isDe
            ? 'Brief erfolgreich ausgelesen und gespeichert!'
            : 'Letter read and saved successfully!',
      );
      Navigator.pop(context, true);
    } else {
      AppSnackbar.error(
        context,
        lastError ?? (isDe ? 'Brief konnte nicht hochgeladen werden.' : 'Failed to upload letter.'),
      );
    }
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
                      Text(
                        isDe ? 'Brief hochladen' : 'Upload letter',
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 22,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                      const SizedBox(height: 16),
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Text(
                          isDe
                              ? 'Steuerbescheide erhalten wir in der Regel elektronisch vom Finanzamt. Das Hochladen ist optional.'
                              : 'We usually receive tax assessments electronically from the tax office. Uploading is optional.',
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                            fontSize: 13,
                            height: 1.35,
                          ),
                        ),
                      ),
                      const SizedBox(height: 18),
                      GestureDetector(
                        onTap: _submitting ? null : () => _showPickSourceModal(isDe),
                        child: Container(
                          height: 110,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(20),
                            border: Border.all(color: AppColors.borderStrong),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              const Icon(Icons.camera_alt_outlined, color: AppColors.primary, size: 22),
                              const SizedBox(width: 10),
                              Text(
                                isDe ? 'Foto oder Datei auswählen' : 'Take photo or choose file',
                                style: const TextStyle(
                                  color: AppColors.primary,
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      if (_files.isNotEmpty) ...[
                        const SizedBox(height: 14),
                        for (int i = 0; i < _files.length; i++)
                          Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                            decoration: BoxDecoration(
                              color: AppColors.emeraldBox,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: AppColors.emeraldIcon.withValues(alpha: 0.4)),
                            ),
                            child: Row(
                              children: [
                                const Icon(Icons.check_circle_rounded, color: AppColors.emeraldIcon, size: 18),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    _files[i].name,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      color: AppColors.emeraldIcon,
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                                GestureDetector(
                                  onTap: () => setState(() => _files.removeAt(i)),
                                  child: const Icon(Icons.close_rounded, color: AppColors.emeraldIcon, size: 18),
                                ),
                              ],
                            ),
                          ),
                      ],
                      const SizedBox(height: 18),
                      Text(
                        isDe ? 'Wann haben Sie den Brief erhalten?' : 'When did you receive the letter?',
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 14,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 8),
                      GestureDetector(
                        onTap: () async {
                          final now = DateTime.now();
                          final picked = await showDatePicker(
                            context: context,
                            initialDate: _receivedDate,
                            firstDate: DateTime(now.year - 2),
                            lastDate: now,
                          );
                          if (picked != null && mounted) setState(() => _receivedDate = picked);
                        },
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: Row(
                            children: [
                              const Icon(Icons.event_rounded, color: AppColors.primary, size: 18),
                              const SizedBox(width: 10),
                              Text(
                                '${_receivedDate.day.toString().padLeft(2, '0')}.${_receivedDate.month.toString().padLeft(2, '0')}.${_receivedDate.year}',
                                style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.textPrimary),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        isDe ? 'Wichtig für Einspruchsfristen.' : 'Important for objection deadlines.',
                        style: const TextStyle(color: AppColors.textSecondary, fontSize: 11.5),
                      ),
                      const SizedBox(height: 18),
                      Text(
                        isDe ? 'Was sollen wir tun?' : 'What should we do',
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 14,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          _actionChoice('Please reply', isDe ? 'Bitte antworten' : 'Please reply'),
                          _actionChoice('Please check', isDe ? 'Bitte prüfen' : 'Please check'),
                          _actionChoice('For information only', isDe ? 'Nur zur Information' : 'For information only'),
                          _actionChoice('Objection', isDe ? 'Einspruch einlegen' : 'File an objection'),
                        ],
                      ),
                    ],
                  ),
                ),
                Container(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  decoration: const BoxDecoration(
                    color: AppColors.background,
                    border: Border(top: BorderSide(color: AppColors.borderLight)),
                  ),
                  child: SizedBox(
                    height: 52,
                    width: double.infinity,
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF10B981),
                        foregroundColor: Colors.white,
                        elevation: 0,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                      ),
                      onPressed: _submitting ? null : () => _handleReadLetter(isDe),
                      child: Text(
                        _submitting
                            ? (isDe ? 'Brief wird gelesen (OCR)...' : 'Reading letter (OCR)...')
                            : (isDe ? 'Brief auslesen' : 'Read letter'),
                        style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _actionChoice(String value, String label) {
    final active = _whatToDo == value;
    return GestureDetector(
      onTap: () => setState(() => _whatToDo = value),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: active ? AppColors.primary : AppColors.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: active ? AppColors.primary : AppColors.border),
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
