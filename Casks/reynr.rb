cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.9.0"
  sha256 arm:   "c9da45825a81c5f6aeb7fc994e3a3dfd0eac5510e04ec17057da1e686c5a43df",
         intel: "aa66f161b309ef1226608432f6d4bc1c690bc968c771a67c08116b78ed574ba3"

  url "https://github.com/reynrhq/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/reynrhq/reynr"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Reynr.app"

  zap trash: [
    "~/.reynr",
    "~/Library/Application Support/dev.aiden.reynr",
    "~/Library/Caches/dev.aiden.reynr",
    "~/Library/Preferences/dev.aiden.reynr.plist",
  ]
end
