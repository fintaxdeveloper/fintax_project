import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../../../models/todo_task.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';

class TimesheetsScreen extends StatefulWidget {
  final UserModel user;
  final List<PayrollEmployee> initialEmployees;

  const TimesheetsScreen({
    super.key,
    required this.user,
    this.initialEmployees = const [],
  });

  @override
  State<TimesheetsScreen> createState() => _TimesheetsScreenState();
}

class _TimesheetsScreenState extends State<TimesheetsScreen> {
  final ImagePicker _picker = ImagePicker();
  int _selectedMonth = 1; // 0: previous month, 1: current month
  int _inputMode = 1; // 0: Photo or file, 1: Type in hours
  bool _loading = false;
  bool _submitting = false;

  List<PayrollEmployee> _employees = [];
  final Map<String, TextEditingController> _hoursControllers = {};

  List<int>? _attachedFileBytes;
  String? _attachedFilename;

  late final List<({String period, String en, String de})> _monthOptions;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    final prev = DateTime(now.year, now.month - 1, 1);
    const monthsEn = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    const monthsDe = [
      'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
      'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
    ];
    _monthOptions = [
      (
        period: '${prev.year}-${prev.month.toString().padLeft(2, '0')}',
        en: '${monthsEn[prev.month - 1]} ${prev.year}',
        de: '${monthsDe[prev.month - 1]} ${prev.year}',
      ),
      (
        period: '${now.year}-${now.month.toString().padLeft(2, '0')}',
        en: '${monthsEn[now.month - 1]} ${now.year}',
        de: '${monthsDe[now.month - 1]} ${now.year}',
      ),
    ];

    _employees = widget.initialEmployees.where((e) => e.isActive).toList();
    _syncControllers();
    if (_employees.isEmpty) {
      _loadEmployees();
    }
  }

  void _syncControllers() {
    for (final emp in _employees) {
      _hoursControllers.putIfAbsent(emp.id, () => TextEditingController());
    }
  }

  Future<void> _loadEmployees() async {
    setState(() => _loading = true);
    final all = await ApiService.fetchPayrollEmployees(
      clientId: widget.user.id,
      status: 'ACTIVE',
    );
    if (!mounted) return;
    setState(() {
      _employees = all.where((e) => e.isActive).toList();
      _syncControllers();
      _loading = false;
    });
  }

  @override
  void dispose() {
    for (final ctrl in _hoursControllers.values) {
      ctrl.dispose();
    }
    super.dispose();
  }

  Future<void> _showFilePickerSheet(bool isDe) async {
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
                isDe ? 'Stundenzettel hochladen' : 'Upload timesheet',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 17,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 12),
              ListTile(
                leading: const Icon(Icons.camera_alt_rounded, color: AppColors.emeraldIcon),
                title: Text(AppTranslations.translate('takePhotoCamera')),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickImage(ImageSource.camera);
                },
              ),
              ListTile(
                leading: const Icon(Icons.photo_library_rounded, color: AppColors.blueIcon),
                title: Text(AppTranslations.translate('chooseFromGallery')),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickImage(ImageSource.gallery);
                },
              ),
              ListTile(
                leading: const Icon(Icons.picture_as_pdf_rounded, color: AppColors.purpleIcon),
                title: Text(AppTranslations.translate('choosePdfFile')),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickFile();
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _pickImage(ImageSource source) async {
    try {
      final XFile? photo = await _picker.pickImage(
        source: source,
        imageQuality: 88,
      );
      if (photo == null) return;
      final bytes = await photo.readAsBytes();
      if (!mounted) return;
      setState(() {
        _attachedFileBytes = bytes;
        _attachedFilename = photo.name.isNotEmpty
            ? photo.name
            : 'timesheet_${DateTime.now().millisecondsSinceEpoch}.jpg';
      });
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

  Future<void> _pickFile() async {
    try {
      final res = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png', 'xlsx', 'csv'],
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
        _attachedFileBytes = bytes;
        _attachedFilename = pf.name;
      });
    } catch (e) {
      if (!mounted) return;
      AppSnackbar.error(context, AppSnackbar.tr('Error: $e', 'Fehler: $e'));
    }
  }

  Future<void> _submitTimesheet(bool isDe) async {
    final hoursMap = <String, String>{};
    for (final emp in _employees) {
      final val = (_hoursControllers[emp.id]?.text ?? '').trim();
      if (val.isNotEmpty) {
        hoursMap[emp.name] = val;
      }
    }

    final hasFile = _attachedFileBytes != null && _attachedFileBytes!.isNotEmpty;
    if (!hasFile && hoursMap.isEmpty) {
      AppSnackbar.warning(
        context,
        isDe
            ? 'Bitte einen Stundenzettel hochladen oder Stunden eingeben.'
            : 'Please upload a timesheet or enter hours.',
      );
      return;
    }

    setState(() => _submitting = true);
    final res = await ApiService.submitPayrollTimesheet(
      clientId: widget.user.id,
      period: _monthOptions[_selectedMonth].period,
      mode: _inputMode == 0 && hasFile ? 'file' : 'hours',
      hoursMap: hoursMap,
      fileBytes: _attachedFileBytes,
      filename: _attachedFilename,
    );
    if (!mounted) return;
    setState(() => _submitting = false);

    if (res['success'] == true) {
      AppSnackbar.success(
        context,
        isDe
            ? 'Stundenzettel an Steuerkanzlei gesendet!'
            : 'Timesheet sent to tax office!',
      );
      Navigator.pop(context, true);
    } else {
      AppSnackbar.error(
        context,
        (res['error'] ?? AppTranslations.translate('uploadFailed')).toString(),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final hasFile = _attachedFileBytes != null && _attachedFileBytes!.isNotEmpty;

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
                          isDe ? 'Stundenzettel' : 'Timesheets',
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
                        isDe ? 'Monat' : 'Month',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          _monthTab(
                            0,
                            isDe ? _monthOptions[0].de : _monthOptions[0].en,
                          ),
                          const SizedBox(width: 10),
                          _monthTab(
                            1,
                            isDe ? _monthOptions[1].de : _monthOptions[1].en,
                          ),
                        ],
                      ),
                      const SizedBox(height: 20),
                      Text(
                        isDe
                            ? 'Wie möchten Sie die Stunden übermitteln?'
                            : 'How would you like to send the hours?',
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 14.5,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.all(4),
                        decoration: BoxDecoration(
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: GestureDetector(
                                onTap: () => setState(() => _inputMode = 0),
                                child: Container(
                                  padding: const EdgeInsets.symmetric(
                                    vertical: 12,
                                  ),
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(
                                    color: _inputMode == 0
                                        ? const Color(0xFF1E293B)
                                        : Colors.transparent,
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Text(
                                    isDe ? 'Foto oder Datei' : 'Photo or file',
                                    style: TextStyle(
                                      color: _inputMode == 0
                                          ? Colors.white
                                          : AppColors.textSecondary,
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                            Expanded(
                              child: GestureDetector(
                                onTap: () => setState(() => _inputMode = 1),
                                child: Container(
                                  padding: const EdgeInsets.symmetric(
                                    vertical: 12,
                                  ),
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(
                                    color: _inputMode == 1
                                        ? const Color(0xFF1E293B)
                                        : Colors.transparent,
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Text(
                                    isDe ? 'Stunden eingeben' : 'Type in hours',
                                    style: TextStyle(
                                      color: _inputMode == 1
                                          ? Colors.white
                                          : AppColors.textSecondary,
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 20),
                      if (_inputMode == 0) ...[
                        GestureDetector(
                          onTap: () => _showFilePickerSheet(isDe),
                          child: Container(
                            height: 150,
                            padding: const EdgeInsets.all(16),
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: AppColors.surface,
                              borderRadius: BorderRadius.circular(20),
                              border: Border.all(
                                color: hasFile
                                    ? AppColors.emeraldIcon
                                    : AppColors.border,
                                width: hasFile ? 1.5 : 1,
                              ),
                            ),
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(
                                  hasFile
                                      ? Icons.check_circle_rounded
                                      : Icons.camera_alt_outlined,
                                  color: AppColors.emeraldIcon,
                                  size: 32,
                                ),
                                const SizedBox(height: 10),
                                Text(
                                  hasFile
                                      ? '📎 $_attachedFilename'
                                      : (isDe
                                          ? 'Stundenzettel fotografieren oder Datei wählen'
                                          : 'Photograph timesheet or choose file'),
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    color: hasFile
                                        ? AppColors.emeraldIcon
                                        : AppColors.textPrimary,
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                if (hasFile) ...[
                                  const SizedBox(height: 6),
                                  TextButton(
                                    onPressed: () => setState(() {
                                      _attachedFileBytes = null;
                                      _attachedFilename = null;
                                    }),
                                    child: Text(
                                      AppTranslations.translate('remove'),
                                      style: const TextStyle(
                                        color: AppColors.error,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ] else if (_loading) ...[
                        const Padding(
                          padding: EdgeInsets.all(40),
                          child: Center(
                            child: CircularProgressIndicator(
                              color: AppColors.primary,
                            ),
                          ),
                        ),
                      ] else if (_employees.isEmpty) ...[
                        Container(
                          padding: const EdgeInsets.all(20),
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(18),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: Text(
                            isDe
                                ? 'Noch keine aktiven Mitarbeiter vorhanden.'
                                : 'No active employees found yet.',
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              color: AppColors.textSecondary,
                              fontSize: 13.5,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ] else ...[
                        Container(
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(22),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: Column(
                            children: [
                              for (int i = 0; i < _employees.length; i++) ...[
                                Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 16,
                                    vertical: 14,
                                  ),
                                  child: Row(
                                    children: [
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              _employees[i].name,
                                              style: const TextStyle(
                                                color: AppColors.textPrimary,
                                                fontSize: 15,
                                                fontWeight: FontWeight.w800,
                                              ),
                                            ),
                                            const SizedBox(height: 2),
                                            Text(
                                              _employees[i].subtitleSummary,
                                              style: const TextStyle(
                                                color: AppColors.textSecondary,
                                                fontSize: 12.5,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                      const SizedBox(width: 12),
                                      SizedBox(
                                        width: 110,
                                        height: 44,
                                        child: TextField(
                                          controller: _hoursControllers[
                                              _employees[i].id],
                                          keyboardType: const TextInputType
                                              .numberWithOptions(decimal: true),
                                          style: const TextStyle(
                                            color: AppColors.textPrimary,
                                            fontSize: 14,
                                            fontWeight: FontWeight.w700,
                                          ),
                                          decoration: InputDecoration(
                                            hintText:
                                                isDe ? 'Stunden' : 'Hours',
                                            hintStyle: TextStyle(
                                              color: AppColors.textSecondary
                                                  .withValues(alpha: 0.5),
                                              fontSize: 13,
                                              fontWeight: FontWeight.w600,
                                            ),
                                            filled: true,
                                            fillColor: AppColors.background,
                                            contentPadding:
                                                const EdgeInsets.symmetric(
                                              horizontal: 12,
                                              vertical: 10,
                                            ),
                                            border: OutlineInputBorder(
                                              borderRadius:
                                                  BorderRadius.circular(12),
                                              borderSide: const BorderSide(
                                                color: AppColors.border,
                                              ),
                                            ),
                                            enabledBorder: OutlineInputBorder(
                                              borderRadius:
                                                  BorderRadius.circular(12),
                                              borderSide: const BorderSide(
                                                color: AppColors.border,
                                              ),
                                            ),
                                            focusedBorder: OutlineInputBorder(
                                              borderRadius:
                                                  BorderRadius.circular(12),
                                              borderSide: const BorderSide(
                                                color: AppColors.primary,
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                if (i < _employees.length - 1)
                                  const Divider(
                                    height: 1,
                                    color: AppColors.border,
                                  ),
                              ],
                            ],
                          ),
                        ),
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
                      onPressed:
                          _submitting ? null : () => _submitTimesheet(isDe),
                      child: _submitting
                          ? const SizedBox(
                              width: 22,
                              height: 22,
                              child: CircularProgressIndicator(
                                color: Colors.white,
                                strokeWidth: 2.2,
                              ),
                            )
                          : Text(
                              isDe
                                  ? 'An Steuerkanzlei senden'
                                  : 'Send to tax office',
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

  Widget _monthTab(int index, String label) {
    final active = _selectedMonth == index;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _selectedMonth = index),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 12),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? AppColors.surface : AppColors.background,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: active ? AppColors.primary : AppColors.border,
              width: active ? 1.5 : 1,
            ),
          ),
          child: Text(
            label,
            style: TextStyle(
              color: active ? AppColors.primary : AppColors.textSecondary,
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      ),
    );
  }
}
