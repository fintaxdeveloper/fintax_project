import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import '../../../../../../core/l10n/translations.dart';
import '../../../../../../core/theme/app_colors.dart';

class CashUploadSubScreen extends StatefulWidget {
  final String title;
  final String monthYearLabel;
  final String description;
  final List<PlatformFile> files;
  final ValueChanged<List<PlatformFile>> onAddFiles;
  final ValueChanged<PlatformFile> onRemoveFile;

  const CashUploadSubScreen({
    super.key,
    required this.title,
    required this.monthYearLabel,
    required this.description,
    required this.files,
    required this.onAddFiles,
    required this.onRemoveFile,
  });

  @override
  State<CashUploadSubScreen> createState() => _CashUploadSubScreenState();
}

class _CashUploadSubScreenState extends State<CashUploadSubScreen> {
  Future<void> _pickNewFiles() async {
    try {
      final res = await FilePicker.platform.pickFiles(
        allowMultiple: true,
        type: FileType.custom,
        allowedExtensions: ['jpg', 'jpeg', 'png', 'pdf'],
        withData: true,
      );
      if (res != null && res.files.isNotEmpty) {
        setState(() => widget.onAddFiles(res.files));
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final isDe = Tr.currentLang == 'de';
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        scrolledUnderElevation: 0,
        iconTheme: const IconThemeData(color: AppColors.textPrimary),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(widget.title, style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w900)),
            Text(widget.monthYearLabel, style: const TextStyle(color: AppColors.textSecondary, fontSize: 11, fontWeight: FontWeight.w600)),
          ],
        ),
        bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: AppColors.borderLight)),
      ),
      body: Column(
        children: [
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(14),
              physics: const BouncingScrollPhysics(),
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: AppColors.borderLight, width: 1.5),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(widget.description, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, fontWeight: FontWeight.w500, height: 1.35)),
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        Expanded(child: _btn(Icons.camera_alt_outlined, isDe ? 'Kamera' : 'Camera')),
                        const SizedBox(width: 8),
                        Expanded(child: _btn(Icons.photo_library_outlined, isDe ? 'Galerie' : 'Gallery')),
                        const SizedBox(width: 8),
                        Expanded(child: _btn(Icons.insert_drive_file_outlined, isDe ? 'Datei' : 'File')),
                      ],
                    ),
                    const SizedBox(height: 18),
                    Text(
                      isDe ? 'Hochgeladen (${widget.files.length})' : 'Uploaded (${widget.files.length})',
                      style: const TextStyle(color: AppColors.textPrimary, fontSize: 14, fontWeight: FontWeight.w900),
                    ),
                    const SizedBox(height: 10),
                    if (widget.files.isEmpty)
                      Container(
                        padding: const EdgeInsets.all(20),
                        alignment: Alignment.center,
                        decoration: BoxDecoration(color: AppColors.background, borderRadius: BorderRadius.circular(14)),
                        child: Text(isDe ? 'Noch keine Dateien hochgeladen' : 'No files uploaded yet', style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5)),
                      )
                    else
                      GridView.builder(
                        shrinkWrap: true,
                        physics: const NeverScrollableScrollPhysics(),
                        itemCount: widget.files.length > 4 ? 4 : widget.files.length,
                        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                          crossAxisCount: 4,
                          crossAxisSpacing: 8,
                          mainAxisSpacing: 8,
                          childAspectRatio: 0.75,
                        ),
                        itemBuilder: (_, idx) {
                          if (idx == 3 && widget.files.length > 4) {
                            return Container(
                              decoration: BoxDecoration(
                                color: AppColors.primaryLight,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: AppColors.primary.withValues(alpha: 0.3)),
                              ),
                              alignment: Alignment.center,
                              child: Text('+${widget.files.length - 3}', style: const TextStyle(color: AppColors.primary, fontSize: 16, fontWeight: FontWeight.w900)),
                            );
                          }
                          final file = widget.files[idx];
                          return Stack(
                            children: [
                              Container(
                                decoration: BoxDecoration(
                                  color: AppColors.background,
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(color: AppColors.borderLight),
                                ),
                                alignment: Alignment.center,
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    const Icon(Icons.insert_drive_file_rounded, color: AppColors.primary, size: 22),
                                    const SizedBox(height: 4),
                                    Padding(
                                      padding: const EdgeInsets.symmetric(horizontal: 4),
                                      child: Text(file.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: AppColors.textPrimary, fontSize: 9.5)),
                                    ),
                                  ],
                                ),
                              ),
                              Positioned(
                                top: 2,
                                right: 2,
                                child: GestureDetector(
                                  onTap: () => setState(() => widget.onRemoveFile(file)),
                                  child: Container(
                                    padding: const EdgeInsets.all(2),
                                    decoration: const BoxDecoration(color: AppColors.error, shape: BoxShape.circle),
                                    child: const Icon(Icons.close, color: Colors.white, size: 10),
                                  ),
                                ),
                              ),
                            ],
                          );
                        },
                      ),
                  ],
                ),
              ),
            ),
          ),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: const BoxDecoration(color: AppColors.surface, border: Border(top: BorderSide(color: AppColors.borderLight))),
            child: SizedBox(
              width: double.infinity,
              height: 48,
              child: ElevatedButton(
                onPressed: () => Navigator.pop(context),
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                  elevation: 0,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                child: Text(isDe ? 'Fertig' : 'Done', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _btn(IconData icon, String label) {
    return SizedBox(
      height: 56,
      child: ElevatedButton(
        onPressed: _pickNewFiles,
        style: ElevatedButton.styleFrom(
          backgroundColor: AppColors.primaryLight,
          foregroundColor: AppColors.primary,
          elevation: 0,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          padding: const EdgeInsets.symmetric(vertical: 6),
        ),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 18),
            const SizedBox(height: 2),
            Text(label, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
          ],
        ),
      ),
    );
  }
}
