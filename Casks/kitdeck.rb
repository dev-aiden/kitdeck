cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.5.6"
  sha256 arm:   "fcda40915a867c8a69ec645b5c5e7e42eaec4cc55ff19ac9a68adb58e968be29",
         intel: "6acb8c41207406c2baf77f37edaed016fa3c00e37cc10799a59e6785d046e11c"

  url "https://github.com/dev-aiden/kitdeck/releases/download/v#{version}/Kitdeck_#{version}_#{arch}.dmg"
  name "Kitdeck"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/dev-aiden/kitdeck"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Kitdeck.app"

  zap trash: [
    "~/.kitdeck",
    "~/Library/Application Support/dev.aiden.kitdeck",
    "~/Library/Caches/dev.aiden.kitdeck",
    "~/Library/Preferences/dev.aiden.kitdeck.plist",
  ]
end
