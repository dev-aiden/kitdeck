cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.9.5"
  sha256 arm:   "982350027c181ea80430afe4219a84efb61ef3c3cd198e7b079e9416e3498998",
         intel: "9fdc07c050096bb6c490fc054a1e63b50b54b2d01424639257632353b02f771b"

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
