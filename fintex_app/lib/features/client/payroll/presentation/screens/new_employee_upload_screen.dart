import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import 'new_employee_screen.dart';

class NewEmployeeUploadScreen extends StatefulWidget {
  final UserModel user;
  const NewEmployeeUploadScreen({super.key, required this.user});

  @override
  State<NewEmployeeUploadScreen> createState() =>
      _NewEmployeeUploadScreenState();
}

class _NewEmployeeUploadScreenState extends State<NewEmployeeUploadScreen> {
  final ImagePicker _picker = ImagePicker();
  final Map<String, ({String filename, List<int> bytes})> _attachedFiles = {};
  bool _scanning = false;

  static const List<Map<String, String>> _docSlots = [
    {
      'key': 'payslip',
      'enTitle': 'Payslip from previous employer',
      'deTitle': 'Lohnsteuerbescheinigung / Gehaltsabrechnung Vorarbeitgeber',
      'enSub':
          'Provides most things: social security no., tax ID, health insurer, religion, children',
      'deSub':
          'Liefert Sozialversicherungsnr., Steuer-ID, Krankenkasse, Konfession, Kinder',
    },
    {
      'key': 'id_card',
      'enTitle': 'ID card or passport',
      'deTitle': 'Personalausweis oder Reisepass',
      'enSub': 'Name, date of birth, place of birth, nationality, address',
      'deSub': 'Name, Geburtsdatum, Geburtsort, Staatsangehörigkeit, Adresse',
    },
    {
      'key': 'bank_card',
      'enTitle': 'Bank card or statement',
      'deTitle': 'Bankkarte oder Kontoauszug',
      'enSub': 'IBAN and account holder',
      'deSub': 'IBAN und Kontoinhaber',
    },
    {
      'key': 'contract',
      'enTitle': 'Employment contract',
      'deTitle': 'Arbeitsvertrag',
      'enSub': 'Start, job, hours, pay, leave',
      'deSub': 'Beginn, Tätigkeit, Stunden, Gehalt, Urlaub',
    },
    {
      'key': 'sv_card',
      'enTitle': 'Social security card',
      'deTitle': 'Sozialversicherungsausweis',
      'enSub': 'Only needed without a previous payslip',
      'deSub': 'Nur erforderlich ohne vorherige Gehaltsabrechnung',
    },
    {
      'key': 'residence_permit',
      'enTitle': 'Residence permit',
      'deTitle': 'Aufenthaltserlaubnis',
      'enSub': 'Only for non-EU nationals',
      'deSub': 'Nur für Nicht-EU-Staatsangehörige',
    },
  ];

  Future<void> _showPickerSheet(String docKey, String title, bool isDe) async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                title,
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 16,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 14),
              ListTile(
                leading: const Icon(Icons.camera_alt_rounded, color: AppColors.emeraldIcon),
                title: Text(isDe ? 'Foto aufnehmen (Kamera)' : 'Take photo (Camera)'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickImage(docKey, ImageSource.camera, isDe);
                },
              ),
              ListTile(
                leading: const Icon(Icons.photo_library_rounded, color: AppColors.blueIcon),
                title: Text(isDe ? 'Aus Galerie wählen' : 'Choose from gallery'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickImage(docKey, ImageSource.gallery, isDe);
                },
              ),
              ListTile(
                leading: const Icon(Icons.picture_as_pdf_rounded, color: AppColors.purpleIcon),
                title: Text(isDe ? 'PDF / Datei wählen' : 'Choose PDF / file'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickFile(docKey, isDe);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _pickImage(String docKey, ImageSource source, bool isDe) async {
    try {
      final XFile? photo = await _picker.pickImage(
        source: source,
        imageQuality: 88,
      );
      if (photo == null) return;
      final bytes = await photo.readAsBytes();
      if (!mounted) return;
      setState(() {
        _attachedFiles[docKey] = (
          filename: photo.name.isNotEmpty
              ? photo.name
              : '${docKey}_${DateTime.now().millisecondsSinceEpoch}.jpg',
          bytes: bytes,
        );
      });
      AppSnackbar.success(
        context,
        isDe ? 'Dokument angehängt!' : 'Document attached!',
      );
    } on PlatformException catch (e) {
      if (!mounted) return;
      AppSnackbar.error(
        context,
        e.message ?? AppTranslations.translate('cameraPermissionDenied'),
      );
    } catch (e) {
      if (!mounted) return;
      AppSnackbar.error(context, AppSnackbar.tr('Error: $e', 'Fehler: $e'));
    }
  }

  Future<void> _pickFile(String docKey, bool isDe) async {
    try {
      final res = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
        withData: true,
      );
      if (res == null || res.files.isEmpty) return;
      final pf = res.files.first;
      var bytes = pf.bytes;
      if (bytes == null && pf.path != null && pf.path!.isNotEmpty) {
        bytes = await File(pf.path!).readAsBytes();
      }
      if (bytes == null || bytes.isEmpty || !mounted) return;
      setState(() {
        _attachedFiles[docKey] = (filename: pf.name, bytes: bytes!);
      });
      AppSnackbar.success(
        context,
        isDe ? 'Datei angehängt!' : 'File attached!',
      );
    } catch (e) {
      if (!mounted) return;
      AppSnackbar.error(context, AppSnackbar.tr('Error: $e', 'Fehler: $e'));
    }
  }

  Future<void> _readDetailsAndContinue(bool isDe) async {
    if (_attachedFiles.isEmpty) {
      AppSnackbar.warning(
        context,
        isDe
            ? 'Bitte mindestens ein Dokument auswählen.'
            : 'Please attach at least one document.',
      );
      return;
    }

    setState(() => _scanning = true);
    final payload = _attachedFiles.entries
        .map(
          (e) => (
            docType: e.key,
            filename: e.value.filename,
            bytes: e.value.bytes,
          ),
        )
        .toList();

    final res = await ApiService.scanEmployeeDocuments(
      clientId: widget.user.id,
      files: payload,
    );

    if (!mounted) return;
    setState(() => _scanning = false);

    final fields = (res['fields'] is Map<String, String>)
        ? res['fields'] as Map<String, String>
        : <String, String>{};
    final sources = (res['sources'] is Map<String, String>)
        ? res['sources'] as Map<String, String>
        : <String, String>{};

    Navigator.pushReplacement(
      context,
      MaterialPageRoute(
        builder: (_) => NewEmployeeScreen(
          user: widget.user,
          prefilledFields: fields,
          documentSources: sources,
        ),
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
                          child: const Icon(
                            Icons.arrow_back_rounded,
                            color: AppColors.textPrimary,
                            size: 20,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          isDe ? 'Neuer Mitarbeiter' : 'New employee',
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
                        isDe ? 'Dokumente hochladen' : 'Upload documents',
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 22,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        isDe
                            ? 'Tippen Sie auf ein Dokument, um ein Foto aufzunehmen oder eine Datei auszuwählen. Keines davon ist obligatorisch.'
                            : 'Tap a document to take a photo or choose a file. None of them is mandatory.',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12.5,
                          height: 1.35,
                        ),
                      ),
                      const SizedBox(height: 18),
                      for (final slot in _docSlots) ...[
                        _buildDocCard(slot, isDe),
                      ],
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
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF10B981),
                        foregroundColor: Colors.white,
                        elevation: 0,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                        ),
                      ),
                      onPressed: _scanning
                          ? null
                          : () => _readDetailsAndContinue(isDe),
                      child: _scanning
                          ? const SizedBox(
                              width: 22,
                              height: 22,
                              child: CircularProgressIndicator(
                                color: Colors.white,
                                strokeWidth: 2.2,
                              ),
                            )
                          : Text(
                              isDe ? 'Details auslesen' : 'Read the details',
                              style: const TextStyle(
                                fontSize: 15.5,
                                fontWeight: FontWeight.w800,
                              ),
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

  Widget _buildDocCard(Map<String, String> slot, bool isDe) {
    final key = slot['key']!;
    final title = isDe ? slot['deTitle']! : slot['enTitle']!;
    final subtitle = isDe ? slot['deSub']! : slot['enSub']!;
    final attached = _attachedFiles[key];
    final hasFile = attached != null;

    return GestureDetector(
      onTap: () => _showPickerSheet(key, title, isDe),
      child: Container(
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(
            color: hasFile ? AppColors.emeraldIcon : AppColors.border,
            width: hasFile ? 1.5 : 1,
          ),
        ),
        child: Row(
          children: [
            Container(
              width: 24,
              height: 24,
              decoration: BoxDecoration(
                color: hasFile ? AppColors.emeraldIcon : Colors.transparent,
                borderRadius: BorderRadius.circular(6),
                border: Border.all(
                  color: hasFile
                      ? AppColors.emeraldIcon
                      : AppColors.borderStrong,
                  width: 2,
                ),
              ),
              child: hasFile
                  ? const Icon(
                      Icons.check_rounded,
                      color: Colors.white,
                      size: 16,
                    )
                  : null,
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 14.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    hasFile ? '📎 ${attached.filename}' : subtitle,
                    style: TextStyle(
                      color: hasFile
                          ? AppColors.emeraldIcon
                          : AppColors.textSecondary,
                      fontSize: 12,
                      fontWeight: hasFile ? FontWeight.w700 : FontWeight.w500,
                      height: 1.35,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            IconButton(
              onPressed: hasFile
                  ? () => setState(() => _attachedFiles.remove(key))
                  : () => _showPickerSheet(key, title, isDe),
              icon: Icon(
                hasFile ? Icons.close_rounded : Icons.camera_alt_outlined,
                color: hasFile ? AppColors.error : AppColors.textSecondary,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
