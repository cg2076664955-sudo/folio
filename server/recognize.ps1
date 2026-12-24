$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.DataWriter,Windows.Foundation,ContentType=WindowsRuntime]
$task=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'})[0]
function Wait-Result($op,$type){$task.MakeGenericMethod($type).Invoke($null,@($op)).GetAwaiter().GetResult()}
while($line=[Console]::ReadLine()){
 $stream=$writer=$bitmap=$null
 try{
  $lang,$data=$line.Split(' ',2)
  $language=[Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages|Where-Object LanguageTag -like "$lang*"|Select-Object -First 1
  if(!$language){throw 'language'}
  $engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
  $stream=[Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
  $writer=[Windows.Storage.Streams.DataWriter]::new($stream)
  $writer.WriteBytes([Convert]::FromBase64String($data))
  $null=Wait-Result $writer.StoreAsync() ([uint32])
  $null=$writer.DetachStream()
  $stream.Seek(0)
  $decoder=Wait-Result ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap=Wait-Result $decoder.GetSoftwareBitmapAsync() ([Windows.Graphics.Imaging.SoftwareBitmap])
  $result=Wait-Result $engine.RecognizeAsync($bitmap) ([Windows.Media.Ocr.OcrResult])
  [Console]::WriteLine('OK '+[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($result.Text)))
 }catch{[Console]::WriteLine('ERR '+$_.Exception.Message)}
 finally{foreach($item in @($writer,$bitmap,$stream)){if($item){$item.Dispose()}}}
}
