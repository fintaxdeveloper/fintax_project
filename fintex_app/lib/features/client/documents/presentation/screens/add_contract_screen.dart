import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../authentication/models/user_model.dart';
import '../../../../../services/api_service.dart';

class AddContractScreen extends StatefulWidget {
  final UserModel user;
  const AddContractScreen({super.key, required this.user});

  @override
  State<AddContractScreen> createState() => _AddContractScreenState();
}

class _AddContractScreenState extends State<AddContractScreen> {
  File? _selectedFile;
  bool _isProcessing = false;
  /// Result after scan + save: the extracted data (name, start, expiry …). null = not read yet.
  Map<String, dynamic>? _result;

  Future<void> _pickFile() async {
    try {
      final res = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf', 'png', 'jpg', 'jpeg'],
      );
      if (res != null && res.files.single.path != null) {
        setState(() {
          _selectedFile = File(res.files.single.path!);
          _result = null;
        });
      }
    } catch (e) {
      debugPrint('[AddContractScreen] pickFile error: $e');
    }
  }

  /// Upload → OCR + AI read the contract → saved directly (no form). The screen then shows
  /// the contract name, start date and expiry date that were read from the document.
  Future<void> _readContract(bool isDe) async {
    if (_selectedFile == null) {
      AppSnackbar.error(context, isDe ? 'Bitte wählen Sie zuerst eine Datei aus' : 'Please select a file first');
      return;
    }

    setState(() {
      _isProcessing = true;
      _result = null;
    });

    try {
      final result = await ApiService.uploadAndReadContract(_selectedFile!);
      if (result == null || result['extracted'] == null) {
        throw Exception(isDe ? 'Vertrag konnte nicht ausgelesen werden' : 'Could not read contract');
      }

      final ext = Map<String, dynamic>.from(result['extracted'] as Map);
      final upFile = result['uploaded_file'] as Map<String, dynamic>?;
      final fileName = _selectedFile!.path.split(RegExp(r'[/\\]')).last;
      final title = (ext['title']?.toString().trim().isNotEmpty ?? false)
          ? ext['title'].toString().trim()
          : fileName.replaceAll(RegExp(r'\.[^.]+$'), '');
      ext['title'] = title;

      final amount = ext['amount'] is num
          ? (ext['amount'] as num).toDouble()
          : double.tryParse(ext['amount']?.toString().replaceAll(',', '.') ?? '') ?? 0.0;

      final created = await ApiService.createContract(
        clientId: widget.user.id,
        title: title,
        category: ext['category']?.toString() ?? 'Other',
        amount: amount,
        rhythm: (ext['rhythm']?.toString() ?? 'monthly').toLowerCase(),
        startDate: ext['start_date']?.toString() ?? '',
        runsUntil: ext['runs_until']?.toString() ?? '',
        noticePeriod: ext['notice_period']?.toString() ?? '',
        cancelByDate: ext['cancel_by_date']?.toString() ?? '',
        documentFilename: upFile?['originalname']?.toString() ?? fileName,
        documentPath: upFile?['path']?.toString(),
      );
      if (created == null) {
        throw Exception(isDe ? 'Vertrag konnte nicht gespeichert werden' : 'Contract could not be saved');
      }

      if (!mounted) return;
      setState(() => _result = ext);
      AppSnackbar.success(context, isDe ? 'Vertrag gelesen und gespeichert' : 'Contract read and saved');
    } catch (e) {
      if (mounted) {
        AppSnackbar.error(context, '$e'.replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) {
        setState(() => _isProcessing = false);
      }
    }
  }

  /// Result card: contract name, start date, expiry date.
  Widget _resultCard(bool isDe, Map<String, dynamic> ext) {
    String fmt(String dmy) => dmy.isEmpty ? '–' : (isDe ? dmy.replaceAll('/', '.') : dmy);
    final title = ext['title']?.toString() ?? '';
    final start = ext['start_date']?.toString() ?? '';
    final runsUntil = ext['runs_until']?.toString() ?? '';
    final openEnded = ext['open_ended'] == true;

    Widget row(String label, String value, {Color? valueColor}) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 7),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 110,
              child: Text(label, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13)),
            ),
            Expanded(
              child: Text(
                value,
                style: TextStyle(
                  color: valueColor ?? AppColors.textPrimary,
                  fontSize: 14.5,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
          ],
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.auto_awesome_rounded, color: Color(0xFF34D399), size: 20),
              const SizedBox(width: 8),
              Text(
                isDe ? 'Aus dem Dokument gelesen' : 'Read from the document',
                style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w900),
              ),
            ],
          ),
          const SizedBox(height: 8),
          row(isDe ? 'Name' : 'Name', title.isEmpty ? '–' : title),
          row(isDe ? 'Beginn' : 'Start date', fmt(start)),
          row(
            isDe ? 'Ablaufdatum' : 'Expiry date',
            openEnded && runsUntil.isEmpty ? (isDe ? 'unbefristet' : 'open-ended') : fmt(runsUntil),
          ),
          const SizedBox(height: 10),
          _expiryBanner(isDe, ext),
        ],
      ),
    );
  }

  /// Shows the expiry read from the scanned document (or that none was found).
  Widget _expiryBanner(bool isDe, Map<String, dynamic> ext) {
    final runsUntil = ext['runs_until']?.toString() ?? '';
    final status = ext['expiry_status']?.toString() ?? 'unknown';
    final source = ext['expiry_source']?.toString() ?? 'not_found';
    final evidence = ext['expiry_evidence']?.toString() ?? '';
    final autoRenewal = ext['auto_renewal']?.toString() ?? '';
    final cancelBy = ext['cancel_by_date']?.toString() ?? '';
    final days = ext['days_until_expiry'] is num ? (ext['days_until_expiry'] as num).toInt() : null;
    final scanOk = ext['scan_ok'] != false;

    String fmt(String dmy) => isDe ? dmy.replaceAll('/', '.') : dmy;

    Color bg;
    Color fg;
    IconData icon;
    String title;
    String subtitle;

    if (!scanOk) {
      bg = const Color(0xFF451A03);
      fg = const Color(0xFFFBBF24);
      icon = Icons.warning_amber_rounded;
      title = isDe ? 'Dokument konnte nicht gelesen werden' : 'Document could not be read';
      subtitle = isDe ? 'Bitte Ablaufdatum manuell eintragen.' : 'Please enter the expiry date manually.';
    } else if (runsUntil.isEmpty && status == 'open_ended') {
      bg = const Color(0xFF0C4A6E);
      fg = const Color(0xFF7DD3FC);
      icon = Icons.all_inclusive_rounded;
      title = isDe ? 'Unbefristeter Vertrag' : 'Open-ended contract';
      subtitle = isDe ? 'Kein Ablaufdatum – läuft bis zur Kündigung.' : 'No expiry date – runs until cancelled.';
    } else if (runsUntil.isEmpty) {
      bg = const Color(0xFF451A03);
      fg = const Color(0xFFFBBF24);
      icon = Icons.event_busy_rounded;
      title = isDe ? 'Kein Ablaufdatum gefunden' : 'No expiry date found';
      subtitle = isDe ? 'Bitte "Gültig bis" manuell eintragen.' : 'Please enter "Runs until" manually.';
    } else {
      final expired = status == 'expired';
      final soon = status == 'soon';
      bg = expired ? const Color(0xFF450A0A) : soon ? const Color(0xFF451A03) : const Color(0xFF064E3B);
      fg = expired ? const Color(0xFFF87171) : soon ? const Color(0xFFFBBF24) : const Color(0xFF34D399);
      icon = expired ? Icons.error_outline_rounded : Icons.event_available_rounded;
      title = '${isDe ? 'Läuft ab am' : 'Expires on'} ${fmt(runsUntil)}';
      if (days == null) {
        subtitle = '';
      } else if (expired) {
        subtitle = isDe ? 'Bereits abgelaufen (vor ${-days} Tagen)' : 'Already expired (${-days} days ago)';
      } else {
        subtitle = isDe ? 'Noch $days Tage' : '$days days left';
      }
      if (cancelBy.isNotEmpty) {
        subtitle += isDe ? ' · Kündigen bis ${fmt(cancelBy)}' : ' · Cancel by ${fmt(cancelBy)}';
      }
      if (source == 'calculated') {
        subtitle += isDe ? '\n(berechnet aus Beginn + Laufzeit)' : '\n(calculated from start + term)';
      }
    }

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: fg.withValues(alpha: 0.5)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: fg, size: 22),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: TextStyle(color: fg, fontSize: 15, fontWeight: FontWeight.w900)),
                if (subtitle.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(subtitle, style: const TextStyle(color: Colors.white70, fontSize: 12, height: 1.35)),
                ],
                if (autoRenewal.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    isDe ? 'Verlängert sich automatisch, wenn nicht gekündigt' : 'Renews automatically if not cancelled',
                    style: const TextStyle(color: Colors.white70, fontSize: 12),
                  ),
                ],
                if (evidence.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text(
                    '„$evidence“',
                    style: const TextStyle(color: Colors.white54, fontSize: 11, fontStyle: FontStyle.italic),
                  ),
                ],
              ],
            ),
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
                // Top App Bar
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
                          isDe ? 'Verträge' : 'Contracts',
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 19,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                      // DE | EN Toggle Pill
                      Container(
                        decoration: BoxDecoration(
                          color: const Color(0xFF1E293B),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            GestureDetector(
                              onTap: () => AppTranslations.changeLanguage('de'),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                decoration: BoxDecoration(
                                  color: isDe ? Colors.white : Colors.transparent,
                                  borderRadius: BorderRadius.circular(18),
                                ),
                                child: Text(
                                  'DE',
                                  style: TextStyle(
                                    color: isDe ? Colors.black : Colors.white60,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                              ),
                            ),
                            GestureDetector(
                              onTap: () => AppTranslations.changeLanguage('en'),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                decoration: BoxDecoration(
                                  color: !isDe ? Colors.white : Colors.transparent,
                                  borderRadius: BorderRadius.circular(18),
                                ),
                                child: Text(
                                  'EN',
                                  style: TextStyle(
                                    color: !isDe ? Colors.black : Colors.white60,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),

                // Main Content
                Expanded(
                  child: ListView(
                    physics: const BouncingScrollPhysics(),
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    children: [
                      Text(
                        isDe ? 'Vertrag hinzufügen' : 'Add contract',
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 22,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                      const SizedBox(height: 14),

                      // Explanatory note
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Text(
                          isDe
                              ? 'Arbeitsverträge gehören in die Personalakte, Satzungen in die Firmendetails.'
                              : 'Employment contracts go to the employee file, the articles of association to company details.',
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                            fontSize: 13,
                            height: 1.35,
                          ),
                        ),
                      ),
                      const SizedBox(height: 18),

                      // Upload Area
                      GestureDetector(
                        onTap: _pickFile,
                        child: Container(
                          padding: const EdgeInsets.all(24),
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(20),
                            border: Border.all(
                              color: _selectedFile != null ? const Color(0xFF10B981) : AppColors.borderStrong,
                              width: 1.5,
                            ),
                          ),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Container(
                                width: 54,
                                height: 54,
                                decoration: BoxDecoration(
                                  color: _selectedFile != null ? const Color(0xFF064E3B) : const Color(0xFF1E293B),
                                  shape: BoxShape.circle,
                                ),
                                child: Icon(
                                  _selectedFile != null ? Icons.check_circle_rounded : Icons.camera_alt_outlined,
                                  color: _selectedFile != null ? const Color(0xFF34D399) : AppColors.primary,
                                  size: 26,
                                ),
                              ),
                              const SizedBox(height: 12),
                              Text(
                                _selectedFile != null
                                    ? _selectedFile!.path.split(RegExp(r'[/\\]')).last
                                    : (isDe ? 'Foto oder Datei auswählen' : 'Take photo or choose file'),
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  color: _selectedFile != null ? Colors.white : AppColors.textPrimary,
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              if (_selectedFile != null) ...[
                                const SizedBox(height: 4),
                                Text(
                                  '${(_selectedFile!.lengthSync() / 1024).toStringAsFixed(1)} KB • ${isDe ? "Tippen zum Ändern" : "Tap to change"}',
                                  style: const TextStyle(color: AppColors.textSecondary, fontSize: 11),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                      if (_result != null) ...[
                        const SizedBox(height: 18),
                        _resultCard(isDe, _result!),
                      ],
                      const SizedBox(height: 18),
                    ],
                  ),
                ),

                // Read contract bottom action button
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
                      onPressed: _isProcessing
                          ? null
                          : _result != null
                              ? () => Navigator.pop(context, true)
                              : () => _readContract(isDe),
                      child: _isProcessing
                          ? Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                                ),
                                const SizedBox(width: 12),
                                Text(
                                  isDe ? 'Wird gescannt und gelesen…' : 'Scanning and reading…',
                                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                                ),
                              ],
                            )
                          : Text(
                              _result != null
                                  ? (isDe ? 'Fertig' : 'Done')
                                  : (isDe ? 'Hochladen & auslesen' : 'Upload & read'),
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
}
