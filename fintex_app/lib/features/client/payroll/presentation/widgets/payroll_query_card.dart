import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';

/// Red "Query from FinTax" box (payroll). The client answers with text and/or photos/files;
/// the answer goes back to the item in the office.
class PayrollQueryCard extends StatefulWidget {
  final Map<String, dynamic> query;
  final bool isDe;
  final String clientId;
  final bool showEmployee;
  final Future<void> Function() onAnswered;

  const PayrollQueryCard({
    super.key,
    required this.query,
    required this.isDe,
    required this.clientId,
    required this.onAnswered,
    this.showEmployee = true,
  });

  @override
  State<PayrollQueryCard> createState() => _PayrollQueryCardState();
}

class _PayrollQueryCardState extends State<PayrollQueryCard> {
  final TextEditingController _answer = TextEditingController();
  final List<File> _files = [];
  bool _sending = false;

  @override
  void dispose() {
    _answer.dispose();
    super.dispose();
  }

  String _askedLabel() {
    final by = (widget.query['asked_by'] ?? 'FinTax').toString();
    final d = DateTime.tryParse((widget.query['asked_at'] ?? '').toString())?.toLocal();
    if (d == null) return widget.isDe ? 'von $by' : 'from $by';
    final date = '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}/${d.year}';
    return widget.isDe ? 'von $by am $date' : 'from $by on $date';
  }

  Future<void> _pickFiles() async {
    try {
      final res = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowMultiple: true,
        allowedExtensions: ['pdf', 'png', 'jpg', 'jpeg', 'heic'],
      );
      if (res == null) return;
      final picked = res.files.where((f) => f.path != null).map((f) => File(f.path!)).toList();
      setState(() {
        _files.addAll(picked);
        if (_files.length > 5) _files.removeRange(5, _files.length);
      });
    } catch (e) {
      debugPrint('[PayrollQueryCard] pick error: $e');
    }
  }

  Future<void> _send() async {
    final isDe = widget.isDe;
    if (_answer.text.trim().isEmpty && _files.isEmpty) {
      AppSnackbar.error(context, isDe ? 'Bitte Antwort schreiben oder Datei anhängen' : 'Please write an answer or attach a file');
      return;
    }
    setState(() => _sending = true);
    final err = await ApiService.answerPayrollQuery(
      (widget.query['id'] ?? '').toString(),
      answer: _answer.text.trim(),
      files: _files,
      clientId: widget.clientId,
    );
    if (!mounted) return;
    setState(() => _sending = false);
    if (err == null) {
      AppSnackbar.success(context, isDe ? 'Antwort an FinTax gesendet' : 'Answer sent to FinTax');
      await widget.onAnswered();
    } else {
      AppSnackbar.error(context, err);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDe = widget.isDe;
    final emp = (widget.query['emp_name'] ?? '').toString().trim();
    final question = (widget.query['question'] ?? '').toString();

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (widget.showEmployee && emp.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                isDe ? 'Mitarbeiter: $emp' : 'Employee: $emp',
                style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w900),
              ),
            ),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: const Color(0xFF3B1515),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: const Color(0xFFDC2626)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  isDe ? '💬 Rückfrage von FinTax' : '💬 Query from FinTax',
                  style: const TextStyle(color: Color(0xFFF87171), fontSize: 15, fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 2),
                Text(_askedLabel(), style: const TextStyle(color: Colors.white60, fontSize: 12)),
                const SizedBox(height: 10),
                Text(question, style: const TextStyle(color: Colors.white, fontSize: 15, height: 1.35)),
                const SizedBox(height: 14),
                Text(isDe ? 'Ihre Antwort' : 'Your answer', style: const TextStyle(color: Colors.white60, fontSize: 12)),
                const SizedBox(height: 6),
                TextField(
                  controller: _answer,
                  minLines: 3,
                  maxLines: 6,
                  style: const TextStyle(color: Colors.white),
                  decoration: InputDecoration(
                    filled: true,
                    fillColor: const Color(0xFF111827),
                    contentPadding: const EdgeInsets.all(12),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: const BorderSide(color: Color(0xFF374151)),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: const BorderSide(color: Color(0xFF374151)),
                    ),
                  ),
                ),
                for (final f in _files) ...[
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      const Icon(Icons.attach_file_rounded, color: Colors.white70, size: 16),
                      const SizedBox(width: 4),
                      Expanded(
                        child: Text(
                          f.path.split(RegExp(r'[/\\]')).last,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(color: Colors.white70, fontSize: 12.5),
                        ),
                      ),
                      GestureDetector(
                        onTap: () => setState(() => _files.remove(f)),
                        child: const Icon(Icons.close_rounded, color: Colors.white54, size: 18),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: _sending ? null : _pickFiles,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: Colors.white,
                          side: const BorderSide(color: Color(0xFF7F1D1D)),
                          padding: const EdgeInsets.symmetric(vertical: 14),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        child: Text(
                          isDe ? '📷 Foto oder Datei anhängen' : '📷 Attach photo or file',
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: ElevatedButton(
                        onPressed: _sending ? null : _send,
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFFB91C1C),
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 14),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        child: _sending
                            ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                            : Text(isDe ? 'Antwort senden' : 'Send answer', style: const TextStyle(fontWeight: FontWeight.w900)),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
