import 'dart:math' as math;
import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:open_filex/open_filex.dart';

import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';

/// Chat between the client and FinTax ("Messages" tab of the bottom bar).
class MessagesScreen extends StatefulWidget {
  final UserModel user;

  /// true = shown as a tab of MainShell (no back button, room for the floating bottom bar).
  final bool embedded;

  /// false while another tab is shown: no polling, nothing is marked as read.
  final bool active;

  const MessagesScreen({super.key, required this.user, this.embedded = false, this.active = true});

  @override
  State<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends State<MessagesScreen> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  List<Map<String, dynamic>> _messages = [];
  bool _loading = true;
  bool _sending = false;
  bool _loadFailed = false;
  Timer? _poll;

  /// Picture or PDF chosen with the paperclip, sent with the next "send".
  File? _pending;
  String? _pendingName;

  /// Picture previews of sent files, loaded once per message.
  final Map<String, Future<Uint8List?>> _thumbs = {};
  String? _opening;

  static const int _maxFileBytes = 20 * 1024 * 1024;

  bool get _isDe => Tr.currentLang == 'de';

  @override
  void initState() {
    super.initState();
    _load(first: true);
    // new answers from FinTax appear while the chat is open
    _poll = Timer.periodic(const Duration(seconds: 10), (_) {
      if (widget.active) _load();
    });
  }

  @override
  void didUpdateWidget(covariant MessagesScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    // tab opened again -> fetch new answers and mark them as read
    if (widget.active && !oldWidget.active) _load(first: true);
  }

  @override
  void dispose() {
    _poll?.cancel();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load({bool first = false}) async {
    final list = await ApiService.fetchMessages(widget.user.id);
    if (!mounted) return;
    final grew = list != null && list.length != _messages.length;
    setState(() {
      if (list != null) _messages = list;
      _loadFailed = list == null && _messages.isEmpty;
      _loading = false;
    });
    if (list != null && (first || grew)) {
      if (widget.active) await ApiService.markMessagesRead(widget.user.id);
      _scrollToEnd();
    }
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.animateTo(
          _scroll.position.maxScrollExtent,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if ((text.isEmpty && _pending == null) || _sending) return;
    setState(() => _sending = true);
    Map<String, dynamic>? msg;
    String? err;
    if (_pending != null) {
      final res = await ApiService.sendMessageAttachment(widget.user.id, _pending!, text: text);
      msg = res['message'] as Map<String, dynamic>?;
      err = res['error']?.toString();
    } else {
      msg = await ApiService.sendMessage(widget.user.id, text);
    }
    if (!mounted) return;
    setState(() => _sending = false);
    if (msg == null) {
      AppSnackbar.error(
        context,
        err != null && err.isNotEmpty
            ? err
            : (_isDe ? 'Nachricht konnte nicht gesendet werden.' : 'Message could not be sent.'),
      );
      return;
    }
    _input.clear();
    final sent = msg;
    setState(() {
      _messages = [..._messages, sent];
      _pending = null;
      _pendingName = null;
    });
    _scrollToEnd();
  }

  // ---------------- attachments ----------------

  Future<void> _setPending(File file, String name) async {
    try {
      final size = await file.length();
      if (size > _maxFileBytes) {
        if (!mounted) return;
        AppSnackbar.error(context, _isDe ? 'Datei zu groß (max. 20 MB).' : 'File too large (max 20 MB).');
        return;
      }
    } catch (_) {}
    if (!mounted) return;
    setState(() {
      _pending = file;
      _pendingName = name;
    });
  }

  Future<void> _pickImage(ImageSource source) async {
    try {
      final x = await ImagePicker().pickImage(source: source, imageQuality: 85, maxWidth: 2400, maxHeight: 2400);
      if (x == null) return;
      await _setPending(File(x.path), x.name);
    } catch (e) {
      debugPrint('[Messages] image pick error: $e');
      if (mounted) AppSnackbar.error(context, _isDe ? 'Bild konnte nicht geöffnet werden.' : 'Picture could not be opened.');
    }
  }

  Future<void> _pickFile() async {
    try {
      final res = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowMultiple: false,
        allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic'],
      );
      final f = res?.files.firstOrNull;
      if (f == null || f.path == null) return;
      await _setPending(File(f.path!), f.name);
    } catch (e) {
      debugPrint('[Messages] file pick error: $e');
    }
  }

  void _showAttachSheet() {
    showModalBottomSheet(
      context: context,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(8, 12, 8, 8),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(width: 40, height: 4, decoration: BoxDecoration(color: AppColors.border, borderRadius: BorderRadius.circular(2))),
              const SizedBox(height: 12),
              ListTile(
                leading: const Icon(Icons.photo_camera_outlined, color: AppColors.primary),
                title: Text(_isDe ? 'Foto aufnehmen' : 'Take a photo'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickImage(ImageSource.camera);
                },
              ),
              ListTile(
                leading: const Icon(Icons.photo_library_outlined, color: AppColors.primary),
                title: Text(_isDe ? 'Bild aus Galerie' : 'Picture from gallery'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickImage(ImageSource.gallery);
                },
              ),
              ListTile(
                leading: const Icon(Icons.picture_as_pdf_outlined, color: AppColors.primary),
                title: Text(_isDe ? 'PDF oder Datei' : 'PDF or file'),
                subtitle: Text(_isDe ? 'PDF, JPG, PNG · max. 20 MB' : 'PDF, JPG, PNG · max 20 MB'),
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

  bool _isPreviewImage(Map<String, dynamic> att) =>
      RegExp(r'^image/(jpeg|png|webp)$', caseSensitive: false).hasMatch((att['mime'] ?? '').toString());

  String _fileSize(dynamic bytes) {
    final n = (bytes is num) ? bytes.toDouble() : double.tryParse('$bytes') ?? 0;
    if (n < 1024) return '${n.toInt()} B';
    if (n < 1024 * 1024) return '${(n / 1024).round()} KB';
    return '${(n / (1024 * 1024)).toStringAsFixed(1)} MB';
  }

  Future<void> _openAttachment(Map<String, dynamic> m) async {
    final id = (m['id'] ?? '').toString();
    final att = Map<String, dynamic>.from(m['attachment'] as Map);
    if (id.isEmpty || _opening != null) return;
    setState(() => _opening = id);
    final file = await ApiService.downloadMessageAttachment(id, (att['name'] ?? 'file').toString());
    if (!mounted) return;
    setState(() => _opening = null);
    if (file == null) {
      AppSnackbar.error(context, _isDe ? 'Datei konnte nicht geladen werden.' : 'File could not be loaded.');
      return;
    }
    final result = await OpenFilex.open(file.path);
    if (result.type != ResultType.done && mounted) {
      AppSnackbar.error(context, _isDe ? 'Keine App zum Öffnen gefunden.' : 'No app found to open this file.');
    }
  }

  void _showPicture(Uint8List bytes) {
    showDialog(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: Colors.black,
        insetPadding: const EdgeInsets.all(12),
        child: Stack(
          children: [
            InteractiveViewer(maxScale: 5, child: Center(child: Image.memory(bytes))),
            Positioned(
              top: 4,
              right: 4,
              child: IconButton(
                icon: const Icon(Icons.close_rounded, color: Colors.white),
                onPressed: () => Navigator.pop(ctx),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _attachmentView(Map<String, dynamic> m, bool mine) {
    final att = Map<String, dynamic>.from(m['attachment'] as Map);
    final id = (m['id'] ?? '').toString();
    final name = (att['name'] ?? 'file').toString();
    if (_isPreviewImage(att) && id.isNotEmpty) {
      final future = _thumbs.putIfAbsent(id, () => ApiService.fetchMessageAttachmentBytes(id));
      return FutureBuilder<Uint8List?>(
        future: future,
        builder: (_, snap) {
          if (snap.connectionState != ConnectionState.done) {
            return Container(
              width: 200,
              height: 140,
              decoration: BoxDecoration(color: mine ? Colors.white24 : AppColors.background, borderRadius: BorderRadius.circular(12)),
              child: const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2))),
            );
          }
          final bytes = snap.data;
          if (bytes == null) return _fileCard(m, att, name, mine);
          return GestureDetector(
            onTap: () => _showPicture(bytes),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 240, maxHeight: 220),
                child: Image.memory(bytes, fit: BoxFit.cover),
              ),
            ),
          );
        },
      );
    }
    return _fileCard(m, att, name, mine);
  }

  Widget _fileCard(Map<String, dynamic> m, Map<String, dynamic> att, String name, bool mine) {
    final isPdf = (att['mime'] ?? '').toString().contains('pdf');
    final busy = _opening == (m['id'] ?? '').toString();
    return InkWell(
      onTap: () => _openAttachment(m),
      borderRadius: BorderRadius.circular(12),
      child: Container(
        padding: const EdgeInsets.all(10),
        constraints: const BoxConstraints(minWidth: 180, maxWidth: 260),
        decoration: BoxDecoration(
          color: mine ? Colors.white.withValues(alpha: 0.15) : AppColors.background,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: mine ? Colors.white30 : AppColors.border),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(
                color: mine ? Colors.white24 : const Color(0xFFFEE2E2),
                borderRadius: BorderRadius.circular(8),
              ),
              alignment: Alignment.center,
              child: busy
                  ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                  : (isPdf
                      ? Text('PDF', style: TextStyle(color: mine ? Colors.white : const Color(0xFFB91C1C), fontSize: 11, fontWeight: FontWeight.w900))
                      : Icon(Icons.insert_drive_file_outlined, size: 20, color: mine ? Colors.white : AppColors.textSecondary)),
            ),
            const SizedBox(width: 10),
            Flexible(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: mine ? Colors.white : AppColors.textPrimary, fontSize: 13.5, fontWeight: FontWeight.w700),
                  ),
                  Text(
                    '${_fileSize(att['size'])} · ${_isDe ? 'öffnen' : 'open'}',
                    style: TextStyle(color: mine ? Colors.white70 : AppColors.textTertiary, fontSize: 11),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _pendingChip() {
    final name = _pendingName ?? 'file';
    final isImage = RegExp(r'\.(jpe?g|png|webp)$', caseSensitive: false).hasMatch(name) ||
        RegExp(r'\.(jpe?g|png|webp)$', caseSensitive: false).hasMatch(_pending!.path);
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 8, 12, 0),
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        color: const Color(0xFFEFF6FF),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFBFDBFE)),
      ),
      child: Row(
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: isImage
                ? Image.file(_pending!, width: 40, height: 40, fit: BoxFit.cover)
                : Container(
                    width: 40,
                    height: 40,
                    color: const Color(0xFFDBEAFE),
                    alignment: Alignment.center,
                    child: const Icon(Icons.picture_as_pdf_outlined, color: Color(0xFF1D4ED8), size: 20),
                  ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: AppColors.textPrimary)),
                Text(
                  _isDe ? 'Wird mit Senden geschickt' : 'Sent when you tap send',
                  style: const TextStyle(fontSize: 11, color: AppColors.textSecondary),
                ),
              ],
            ),
          ),
          IconButton(
            tooltip: _isDe ? 'Entfernen' : 'Remove',
            icon: const Icon(Icons.close_rounded, size: 20, color: AppColors.textSecondary),
            onPressed: _sending
                ? null
                : () => setState(() {
                      _pending = null;
                      _pendingName = null;
                    }),
          ),
        ],
      ),
    );
  }

  String _time(String? iso) {
    final d = DateTime.tryParse(iso ?? '')?.toLocal();
    if (d == null) return '';
    String two(int n) => n.toString().padLeft(2, '0');
    final now = DateTime.now();
    final sameDay = d.year == now.year && d.month == now.month && d.day == now.day;
    return sameDay ? '${two(d.hour)}:${two(d.minute)}' : '${two(d.day)}.${two(d.month)}. ${two(d.hour)}:${two(d.minute)}';
  }

  /// Space under the input field: phone buttons, or (as a tab) the floating bottom bar.
  double _inputBottomPadding(BuildContext context) {
    final mq = MediaQuery.of(context);
    final safe = mq.viewPadding.bottom;
    if (!widget.embedded) return 8.0 + safe;
    // Keyboard open: the bottom bar is hidden behind it and the main Scaffold already lifts the body.
    // Some phones also report the system button bar here, so only a real keyboard (> 120 dp) counts.
    final view = View.of(context);
    final keyboardDp = view.viewInsets.bottom / view.devicePixelRatio;
    if (keyboardDp > 120) return 8.0;
    // Floating bottom bar = 70 + its bottom gap (system buttons or 14). The main Scaffold (extendBody)
    // also passes the bar height as padding – take the larger one so the input never sits under the bar.
    final double bar = 70.0 + (safe > 0 ? safe : 14.0);
    return 8.0 + math.max(bar, mq.padding.bottom);
  }

  Widget _bubble(Map<String, dynamic> m) {
    final mine = m['sender'] == 'client';
    final read = mine && (m['read_at'] ?? '').toString().isNotEmpty;
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.78),
        margin: const EdgeInsets.symmetric(vertical: 4),
        padding: const EdgeInsets.fromLTRB(12, 9, 12, 7),
        decoration: BoxDecoration(
          color: mine ? AppColors.primary : AppColors.surface,
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(16),
            topRight: const Radius.circular(16),
            bottomLeft: Radius.circular(mine ? 16 : 4),
            bottomRight: Radius.circular(mine ? 4 : 16),
          ),
          border: mine ? null : Border.all(color: AppColors.border),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (!mine)
              Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: Text(
                  (m['sender_name'] ?? 'FinTax').toString(),
                  style: const TextStyle(color: AppColors.primary, fontSize: 11.5, fontWeight: FontWeight.w800),
                ),
              ),
            if (m['attachment'] is Map) ...[
              _attachmentView(m, mine),
              if ((m['text'] ?? '').toString().isNotEmpty) const SizedBox(height: 6),
            ],
            if ((m['text'] ?? '').toString().isNotEmpty)
              Text(
                (m['text'] ?? '').toString(),
                style: TextStyle(color: mine ? Colors.white : AppColors.textPrimary, fontSize: 14.5, height: 1.3),
              ),
            const SizedBox(height: 3),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  _time(m['created_at']?.toString()),
                  style: TextStyle(color: mine ? Colors.white70 : AppColors.textTertiary, fontSize: 10.5),
                ),
                if (mine) ...[
                  const SizedBox(width: 4),
                  Icon(read ? Icons.done_all_rounded : Icons.done_rounded, size: 14, color: read ? AppColors.accentGold : Colors.white70),
                ],
              ],
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      resizeToAvoidBottomInset: !widget.embedded,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        automaticallyImplyLeading: !widget.embedded,
        iconTheme: const IconThemeData(color: AppColors.textPrimary),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('FinTax', style: TextStyle(color: AppColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w800)),
            Text(
              _isDe ? 'Nachricht an Ihr Steuerbüro' : 'Message your tax office',
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
            ),
          ],
        ),
      ),
      body: Column(
        children: [
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator(color: AppColors.primary))
                : _loadFailed
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              _isDe ? 'Nachrichten konnten nicht geladen werden.' : 'Messages could not be loaded.',
                              style: const TextStyle(color: AppColors.textSecondary),
                            ),
                            TextButton(onPressed: () => _load(first: true), child: Text(_isDe ? 'Erneut' : 'Retry')),
                          ],
                        ),
                      )
                    : _messages.isEmpty
                        ? Center(
                            child: Padding(
                              padding: const EdgeInsets.all(32),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(Icons.chat_bubble_outline_rounded, size: 48, color: AppColors.textTertiary),
                                  const SizedBox(height: 12),
                                  Text(
                                    _isDe
                                        ? 'Noch keine Nachrichten.\nSchreiben Sie FinTax Ihre Frage.'
                                        : 'No messages yet.\nWrite your question to FinTax.',
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(color: AppColors.textSecondary, height: 1.4),
                                  ),
                                ],
                              ),
                            ),
                          )
                        : RefreshIndicator(
                            onRefresh: () => _load(first: true),
                            child: ListView.builder(
                              controller: _scroll,
                              padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
                              itemCount: _messages.length,
                              itemBuilder: (_, i) => _bubble(_messages[i]),
                            ),
                          ),
          ),
          // input bar (kept above the keyboard and the phone's navigation buttons)
          Container(
            color: AppColors.surface,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (_pending != null) _pendingChip(),
                Padding(
                  padding: EdgeInsets.fromLTRB(4, 8, 8, _inputBottomPadding(context)),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      IconButton(
                        tooltip: _isDe ? 'Bild oder PDF anhängen' : 'Attach picture or PDF',
                        onPressed: _sending ? null : _showAttachSheet,
                        icon: const Icon(Icons.attach_file_rounded, color: AppColors.textSecondary),
                      ),
                      Expanded(
                        child: TextField(
                          controller: _input,
                          minLines: 1,
                          maxLines: 5,
                          maxLength: 4000,
                          textCapitalization: TextCapitalization.sentences,
                          decoration: InputDecoration(
                            counterText: '',
                            hintText: _isDe ? 'Nachricht schreiben …' : 'Write a message …',
                            filled: true,
                            fillColor: AppColors.background,
                            contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(22), borderSide: BorderSide.none),
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      Material(
                        color: AppColors.primary,
                        shape: const CircleBorder(),
                        child: InkWell(
                          customBorder: const CircleBorder(),
                          onTap: _sending ? null : _send,
                          child: Padding(
                            padding: const EdgeInsets.all(11),
                            child: _sending
                                ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                                : const Icon(Icons.send_rounded, color: Colors.white, size: 20),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
