import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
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

  Future<void> _pickFile() async {
    try {
      final res = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf', 'png', 'jpg', 'jpeg'],
      );
      if (res != null && res.files.single.path != null) {
        setState(() {
          _selectedFile = File(res.files.single.path!);
        });
      }
    } catch (e) {
      debugPrint('[AddContractScreen] pickFile error: $e');
    }
  }

  Future<void> _readContract(bool isDe) async {
    if (_selectedFile == null) {
      AppSnackbar.error(context, isDe ? 'Bitte wählen Sie zuerst eine Datei aus' : 'Please select a file first');
      return;
    }

    setState(() => _isProcessing = true);

    try {
      final result = await ApiService.uploadAndReadContract(_selectedFile!);
      if (result == null || result['extracted'] == null) {
        throw Exception(isDe ? 'Vertrag konnte nicht ausgelesen werden' : 'Could not read contract');
      }

      final ext = result['extracted'] as Map<String, dynamic>;
      final upFile = result['uploaded_file'] as Map<String, dynamic>?;

      if (!mounted) return;

      // Show review dialog to verify AI-extracted fields
      _showConfirmDialog(isDe, ext, upFile);
    } catch (e) {
      if (mounted) {
        AppSnackbar.error(context, '$e');
      }
    } finally {
      if (mounted) {
        setState(() => _isProcessing = false);
      }
    }
  }

  void _showConfirmDialog(bool isDe, Map<String, dynamic> ext, Map<String, dynamic>? upFile) {
    final titleController = TextEditingController(text: ext['title']?.toString() ?? 'Neuer Vertrag');
    final categoryController = TextEditingController(text: ext['category']?.toString() ?? 'Other');
    final amountController = TextEditingController(text: ext['amount']?.toString() ?? '0.00');
    final rhythmController = TextEditingController(text: ext['rhythm']?.toString() ?? 'monthly');
    final startController = TextEditingController(text: ext['start_date']?.toString() ?? '');
    final runsUntilController = TextEditingController(text: ext['runs_until']?.toString() ?? '');
    final noticePeriodController = TextEditingController(text: ext['notice_period']?.toString() ?? '');
    final cancelByController = TextEditingController(text: ext['cancel_by_date']?.toString() ?? '');

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF1E293B),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return SafeArea(
          child: Padding(
            padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.all(8),
                            decoration: BoxDecoration(
                              color: const Color(0xFF064E3B),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: const Icon(Icons.auto_awesome_rounded, color: Color(0xFF34D399), size: 20),
                          ),
                          const SizedBox(width: 12),
                          Text(
                            isDe ? 'Vertrag erkannt' : 'Contract Details Read',
                            style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w900),
                          ),
                        ],
                      ),
                      IconButton(
                        icon: const Icon(Icons.close_rounded, color: Colors.white60),
                        onPressed: () => Navigator.pop(ctx),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    isDe
                        ? 'Bitte prüfen Sie die ausgelesenen Daten vor dem Speichern:'
                        : 'Please review the extracted data before saving:',
                    style: const TextStyle(color: Colors.white70, fontSize: 12),
                  ),
                  const SizedBox(height: 14),
                  _expiryBanner(isDe, ext),
                  const SizedBox(height: 16),

                  _editField(isDe ? 'Vertragspartner / Titel' : 'Vendor / Title', titleController),
                  const SizedBox(height: 10),
                  _editField(isDe ? 'Kategorie (Rent, Leasing, Insurance, etc.)' : 'Category', categoryController),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(child: _editField(isDe ? 'Betrag (€)' : 'Amount (€)', amountController, isNumeric: true)),
                      const SizedBox(width: 10),
                      Expanded(child: _editField(isDe ? 'Rhythmus (monthly, yearly)' : 'Rhythm', rhythmController)),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(child: _editField(isDe ? 'Beginn' : 'Start', startController)),
                      const SizedBox(width: 10),
                      Expanded(child: _editField(isDe ? 'Gültig bis' : 'Runs until', runsUntilController)),
                    ],
                  ),
                  const SizedBox(height: 10),
                  _editField(isDe ? 'Kündigungsfrist' : 'Notice period', noticePeriodController),
                  const SizedBox(height: 10),
                  _editField(isDe ? 'Kündigen bis (Datum)' : 'Cancel by date', cancelByController),
                  const SizedBox(height: 20),

                  SizedBox(
                    width: double.infinity,
                    height: 50,
                    child: ElevatedButton(
                      onPressed: () async {
                        final created = await ApiService.createContract(
                          clientId: widget.user.id,
                          title: titleController.text.trim(),
                          category: categoryController.text.trim(),
                          amount: double.tryParse(amountController.text.trim()) ?? 0.0,
                          rhythm: rhythmController.text.trim().toLowerCase(),
                          startDate: startController.text.trim(),
                          runsUntil: runsUntilController.text.trim(),
                          noticePeriod: noticePeriodController.text.trim(),
                          cancelByDate: cancelByController.text.trim(),
                          documentFilename: upFile?['originalname']?.toString() ?? _selectedFile?.path.split(RegExp(r'[/\\]')).last,
                          documentPath: upFile?['path']?.toString() ?? _selectedFile?.path,
                        );

                        Navigator.pop(ctx);
                        if (created != null && mounted) {
                          AppSnackbar.success(context, isDe ? 'Vertrag erfolgreich gespeichert' : 'Contract saved successfully');
                          Navigator.pop(context, true);
                        }
                      },
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF10B981),
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: Text(
                        isDe ? 'Vertrag speichern' : 'Save contract',
                        style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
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

  Widget _editField(String label, TextEditingController controller, {bool isNumeric = false}) {
    return TextField(
      controller: controller,
      keyboardType: isNumeric ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text,
      style: const TextStyle(color: Colors.white, fontSize: 13),
      decoration: InputDecoration(
        labelText: label,
        labelStyle: const TextStyle(color: Colors.white60, fontSize: 12),
        filled: true,
        fillColor: const Color(0xFF0F172A),
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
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
                      onPressed: _isProcessing ? null : () => _readContract(isDe),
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
                                  isDe ? 'Vertrag wird gelesen...' : 'Reading contract with AI...',
                                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                                ),
                              ],
                            )
                          : Text(
                              isDe ? 'Vertrag auslesen' : 'Read contract',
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
